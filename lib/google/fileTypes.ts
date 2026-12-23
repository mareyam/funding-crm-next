/* eslint-disable @typescript-eslint/no-explicit-any */
// Turns any file from an email into something Claude can read: a PDF, a picture or plain text.
// ZIP files and attached emails are opened and every file inside is handled on its own. The file's content decides
// what it is, not its name or the type the email gives it (phones and Jotform often send the wrong one).
export type InFile = { name: string; mime: string; data: Buffer };
/** name: as the AI sees it. data/mime: what is stored on the deal. */
export type Readable = InFile & { pdf?: string; img?: { media_type: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'; data: string }; text?: string };
export type Problem = { file: string; why: string };

/** Calendar invites, signatures and Apple Mail's empty text parts are not documents. */
export const NOT_A_DOC = /(\.(ics|p7s|p7m|asc|vcf)|^ATT\d+\.(txt|html?))$/i;

const MAX_TEXT = 200_000, MAX_INSIDE = 60, MAX_UNZIPPED = 100e6;
const ext = (n: string) => (n.match(/\.([a-z0-9]{1,8})$/i)?.[1] || '').toLowerCase();
const has = (b: Buffer, s: string, enc: BufferEncoding = 'latin1') => b.includes(Buffer.from(s, enc));

function kindOf(f: InFile): string {
  const b = f.data, h = b.subarray(0, 16).toString('latin1'), e = ext(f.name);
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (h.startsWith('\x89PNG')) return 'image/png';
  if (h.startsWith('GIF8')) return 'image/gif';
  if (h.startsWith('RIFF') && h.slice(8, 12) === 'WEBP') return 'image/webp';
  if (h.slice(4, 8) === 'ftyp' && /^(hei[cxsm]|hev[cxsm]|mif1|msf1)/.test(h.slice(8, 12))) return 'heic';
  if (h.startsWith('PK\x03\x04')) return e === 'zip' ? 'zip' : has(b, 'word/document.xml') ? 'docx' : has(b, 'xl/workbook.xml') ? 'xlsx' : 'zip';
  if (b.subarray(0, 1024).includes('%PDF-')) return 'pdf'; // after ZIP: a ZIP can hold a PDF near its start
  if (h.startsWith('\xd0\xcf\x11\xe0')) return has(b, 'EncryptedPackage', 'utf16le') ? 'locked' : 'old';
  if (e === 'eml' || /^message\/rfc822/i.test(f.mime)) return 'eml';
  if (['pdf', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'docx', 'xlsx', 'zip'].includes(e)) return 'damaged';
  if (['txt', 'csv', 'tsv', 'html', 'htm'].includes(e) || /^text\//i.test(f.mime)) return 'text';
  return 'other';
}

/** UTF-16 (Excel "Unicode text") and old Windows files too. */
function decodeText(b: Buffer) {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}
const stripHtml = (s: string) => s.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '').replace(/<\/t[dh]>/gi, ' | ').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

async function sheetText(data: Buffer) {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data as any);
  const val = (v: any): string => v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v !== 'object' ? String(v)
    : v.richText ? v.richText.map((x: any) => x.text).join('') : 'result' in v ? val(v.result) : 'formula' in v || 'sharedFormula' in v ? '' : v.text != null ? val(v.text) : v.error ? String(v.error) : '';
  const out: string[] = [];
  wb.eachSheet((ws) => {
    out.push(`Sheet: ${ws.name}`);
    ws.eachRow((r) => { const c: string[] = []; r.eachCell({ includeEmpty: true }, (x) => { c.push(val(x.value).replace(/\s+/g, ' ')); }); if (c.some(Boolean)) out.push(c.join(' | ')); });
  });
  return out.length > wb.worksheets.length ? out.join('\n') : '';
}

/** The files inside a saved email (.eml). */
function openEml(src: string, depth = 0): InFile[] {
  const at = src.search(/\r?\n\r?\n/);
  if (at < 0 || depth > 6) return [];
  const head = src.slice(0, at).replace(/\r?\n[ \t]+/g, ' '), body = src.slice(at).replace(/^\r?\n\r?\n/, '');
  const h = (n: string) => head.match(new RegExp(`^${n}:\\s*(.*)$`, 'im'))?.[1] || '';
  const type = h('content-type'), param = (s: string, p: string) => s.match(new RegExp(`${p}\\*?="?([^";]+)"?`, 'i'))?.[1]?.trim() || '';
  const bnd = param(type, 'boundary');
  if (/^multipart\//i.test(type) && bnd) return src.slice(at).split(`--${bnd}`).slice(1, -1).flatMap((p) => openEml(p.replace(/^\r?\n/, ''), depth + 1));
  const enc = h('content-transfer-encoding').toLowerCase();
  const data = /base64/.test(enc) ? Buffer.from(body.replace(/[^A-Za-z0-9+/=]/g, ''), 'base64')
    : /quoted/.test(enc) ? Buffer.from(body.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, x) => String.fromCharCode(parseInt(x, 16))), 'latin1') : Buffer.from(body, 'latin1');
  if (/^message\/rfc822/i.test(type)) return openEml(data.toString('latin1'), depth + 1);
  let name = param(h('content-disposition'), 'filename') || param(type, 'name');
  const word = name.match(/^=\?[^?]+\?([BQ])\?(.*)\?=$/i);
  if (word) name = /b/i.test(word[1]) ? Buffer.from(word[2], 'base64').toString('utf8') : word[2].replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (_, x) => String.fromCharCode(parseInt(x, 16)));
  return name ? [{ name, mime: type.split(';')[0].trim(), data }] : [];
}

async function openZip(f: InFile): Promise<InFile[]> {
  const { unzipSync } = await import('fflate');
  let n = 0, size = 0;
  const got = unzipSync(new Uint8Array(f.data), { filter: (x) => {
    if (/(^|\/)(__MACOSX\/|\.)|\/$/.test(x.name)) return false;
    n++; size += x.originalSize;
    if (n > MAX_INSIDE || size > MAX_UNZIPPED) throw new Error('too big');
    return true;
  } });
  return Object.entries(got).map(([name, d]) => ({ name: name.split('/').pop() || name, mime: '', data: Buffer.from(d) }));
}

/** One file → what Claude can read (several for a ZIP or an attached email), and what could not be read with the reason. */
export async function openFile(f: InFile, depth = 0): Promise<{ files: Readable[]; problems: Problem[] }> {
  const bad = (why: string) => ({ files: [], problems: [{ file: f.name, why }] });
  const text = (t: string, empty: string) => {
    const s = t.replace(/\u0000/g, '').trim();
    if (!s) return bad(empty);
    return { files: [{ ...f, text: s.slice(0, MAX_TEXT) }], problems: s.length > MAX_TEXT ? [{ file: f.name, why: 'very long, only the first part was read' }] : [] };
  };
  if (!f.data.length) return bad('the file is empty');
  const kind = kindOf(f);
  try {
    if (kind === 'pdf') return { files: [{ ...f, mime: 'application/pdf', pdf: f.data.toString('base64') }], problems: [] };
    if (kind.startsWith('image/')) return { files: [{ ...f, mime: kind, img: { media_type: kind as any, data: f.data.toString('base64') } }], problems: [] };
    if (kind === 'heic') {
      const { default: convert } = await import('heic-convert');
      const jpg = Buffer.from(await convert({ buffer: f.data as any, format: 'JPEG', quality: 0.85 }));
      return { files: [{ name: f.name, mime: 'image/jpeg', data: jpg, img: { media_type: 'image/jpeg', data: jpg.toString('base64') } }], problems: [] };
    }
    if (kind === 'docx') { f = { ...f, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }; const { default: mammoth } = await import('mammoth'); return text((await mammoth.extractRawText({ buffer: f.data })).value, 'the Word file has no text in it'); }
    if (kind === 'xlsx') f = { ...f, mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
    if (kind === 'xlsx') return text(await sheetText(f.data), 'the Excel file is empty');
    if (kind === 'text') { const html = /html/i.test(f.mime); f = { ...f, mime: ext(f.name) === 'csv' ? 'text/csv' : 'text/plain' }; const t = decodeText(f.data); return text(/^html?$/.test(ext(f.name)) || html ? stripHtml(t) : t, 'the file is empty'); }
    if (kind === 'zip' || kind === 'eml') {
      if (depth >= 3) return bad('too many files packed inside each other');
      if (kind === 'zip' && f.data.length > 8 && (f.data[6] & 1)) return bad('password-protected');
      const inside = (kind === 'zip' ? await openZip(f) : openEml(f.data.toString('latin1'))).filter((x) => !NOT_A_DOC.test(x.name));
      if (!inside.length) return kind === 'eml' ? { files: [], problems: [] } : bad('the ZIP file is empty');
      const parts = [];
      for (const x of inside) parts.push(await openFile(x, depth + 1));
      return { files: parts.flatMap((p) => p.files), problems: parts.flatMap((p) => p.problems).map((p) => ({ ...p, file: `${p.file} (in ${f.name})` })) };
    }
  } catch (e) { return bad((e as Error).message === 'too big' ? 'too big to open' : 'damaged, it could not be opened'); }
  if (kind === 'locked') return bad('password-protected');
  if (kind === 'old') return bad(`old Office file (.${ext(f.name) || 'doc/.xls'}), needs to be sent as PDF, .docx or .xlsx`);
  if (kind === 'damaged') return bad('damaged, it could not be opened');
  return bad(`this file type${ext(f.name) ? ` (.${ext(f.name)})` : ''} can't be read`);
}
