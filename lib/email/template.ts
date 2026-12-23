/* eslint-disable @typescript-eslint/no-explicit-any */
// Branded HTML email layout (user, 12/19): the "Allstate Fund Pros" card used for lender submissions and merchant follow-ups.
// Kicker line, big title, subtitle, a white card with greeting, paragraphs, a green "box" of label/value rows,
// optional sections (bullets or label/value rows), numbered next steps, signature and a small footer.
// Everything is inline-styled so Gmail and Outlook show it the same. A plain-text copy goes with it.

export const SIGNER = 'Patrick Stuart';
export const COMPANY = 'Allstate Fund Pros';
export const PHONE = '(516) 321-0910';

export type Row = { icon?: string; label: string; value: string };
export type Section = { icon?: string; title: string; bullets?: string[]; rows?: Row[] };
export type EmailSpec = {
  kicker: string; // e.g. "SUBMISSION" -> "ALLSTATE FUND PROS · SUBMISSION"
  title: string; // e.g. "📂 WT TRIM & FINISH CARPENTRY LLC: $15K–$20K"
  subtitle?: string;
  greeting: string; // "Hi Likety team,"
  paragraphs: string[];
  box?: { title: string; rows: Row[] };
  sections?: Section[];
  steps?: string[];
  closing?: string; // "Just reply here with the PDFs."
  footer?: string;
  exact?: string; // the whole email word for word (greeting, text and footer): nothing is added but the company name on top
};

const esc = (s: any) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// **bold** inside bullets
const rich = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
const telHref = (p: string) => 'tel:+1' + p.replace(/\D/g, '');

const F = "font-family:Arial,Helvetica,sans-serif;color:#1f2328";
const rowsHtml = (rows: Row[], pad = '6px 0') => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${rows.map((r) =>
  `<tr><td style="${F};font-size:14px;padding:${pad}">${r.icon ? esc(r.icon) + ' ' : ''}${esc(r.label)}</td><td align="right" style="${F};font-size:14px;font-weight:bold;padding:${pad}">${esc(r.value)}</td></tr>`).join('')}</table>`;

/** Exact text as HTML: blank line = new paragraph, "* " and "1. " lines = a list, links can be clicked. */
function exactHtml(text: string) {
  const link = (s: string) => esc(s).replace(/(https?:\/\/|mailto:)[^\s<]*[^\s<.,;:!?)]/g, (u) => `<a href="${u}" style="color:#1a56db">${u}</a>`);
  const body = text.split(/\n\s*\n/).filter((p) => p.trim()).map((p) => {
    const lines = p.trim().split('\n'), bullets = lines.every((l) => /^\* /.test(l));
    if (!bullets && !lines.every((l) => /^\d+\. /.test(l))) return `<p style="${F};font-size:14px;line-height:1.6;margin:0 0 12px">${lines.map(link).join('<br>')}</p>`;
    const tag = bullets ? 'ul' : 'ol';
    return `<${tag} style="${F};font-size:14px;line-height:1.6;margin:0 0 12px;padding-left:22px">${lines.map((l) => `<li>${link(l.replace(/^(\*|\d+\.) /, ''))}</li>`).join('')}</${tag}>`;
  }).join('');
  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#ffffff">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%"><tr><td>
<div style="${F};font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#444;margin-bottom:10px">${esc(COMPANY)}</div>
<div style="border:1px solid #e3e6ea;border-radius:10px;padding:24px 24px 12px">${body}</div></td></tr></table></td></tr></table></body></html>`;
}

export function renderHtml(e: EmailSpec) {
  if (e.exact) return exactHtml(e.exact);
  const box = e.box && e.box.rows.length ? `<div style="border:1px solid #d9e2dc;border-left:4px solid #4a9d84;border-radius:8px;padding:14px 18px;margin:18px 0">
<div style="${F};font-size:16px;font-weight:bold;color:#4a9d84;margin-bottom:6px">${esc(e.box.title)}</div>${rowsHtml(e.box.rows)}</div>` : '';
  const sections = (e.sections || []).filter((s) => (s.bullets && s.bullets.length) || (s.rows && s.rows.length)).map((s) =>
    `<div style="${F};font-size:16px;font-weight:bold;margin:20px 0 8px">${s.icon ? esc(s.icon) + ' ' : ''}${esc(s.title)}</div>`
    + (s.bullets ? `<ul style="${F};font-size:14px;line-height:1.6;margin:0;padding-left:22px">${s.bullets.map((b) => `<li>${rich(b)}</li>`).join('')}</ul>` : '')
    + (s.rows ? rowsHtml(s.rows, '5px 0') : '')).join('');
  const steps = e.steps && e.steps.length ? `<div style="${F};font-size:16px;font-weight:bold;margin:20px 0 8px">📋 Next steps</div>
<ol style="${F};font-size:14px;line-height:1.6;margin:0;padding-left:22px">${e.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : '';
  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#ffffff">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%"><tr><td>
<div style="${F};font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#444">${esc(COMPANY)} · ${esc(e.kicker)}</div>
<div style="${F};font-size:24px;font-weight:bold;line-height:1.3;margin:8px 0 6px">${esc(e.title)}</div>
${e.subtitle ? `<div style="${F};font-size:15px;margin-bottom:16px">${esc(e.subtitle)}</div>` : ''}
<div style="border:1px solid #e3e6ea;border-radius:10px;padding:24px 24px 18px">
<p style="${F};font-size:14px;line-height:1.6;margin:0 0 12px">${esc(e.greeting)}</p>
${e.paragraphs.map((p) => `<p style="${F};font-size:14px;line-height:1.6;margin:0 0 12px">${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}
${box}${sections}${steps}
${e.closing ? `<p style="${F};font-size:14px;line-height:1.6;margin:16px 0 0">${esc(e.closing)}</p>` : ''}
<p style="${F};font-size:14px;line-height:1.6;margin:20px 0 0"><b>${esc(SIGNER)}</b><br>${esc(COMPANY)}<br>📞 Call or text: <a href="${telHref(PHONE)}" style="color:#1a56db">${esc(PHONE)}</a></p>
${e.footer ? `<p style="${F};font-size:11px;color:#6b7280;margin:18px 0 0">${esc(e.footer)}</p>` : ''}
</div></td></tr></table></td></tr></table></body></html>`;
}

export function renderText(e: EmailSpec) {
  if (e.exact) return e.exact;
  const out: string[] = [e.title, ...(e.subtitle ? [e.subtitle] : []), '', e.greeting, '', ...e.paragraphs.flatMap((p) => [p, ''])];
  if (e.box && e.box.rows.length) out.push(e.box.title, ...e.box.rows.map((r) => `- ${r.label}: ${r.value}`), '');
  for (const s of e.sections || []) {
    const items = [...(s.bullets || []).map((b) => '- ' + b.replace(/\*\*/g, '')), ...(s.rows || []).map((r) => `- ${r.label}: ${r.value}`)];
    if (items.length) out.push(s.title, ...items, '');
  }
  if (e.steps && e.steps.length) out.push('Next steps', ...e.steps.map((s, i) => `${i + 1}. ${s}`), '');
  if (e.closing) out.push(e.closing, '');
  out.push(SIGNER, COMPANY, `Call or text: ${PHONE}`);
  if (e.footer) out.push('', e.footer);
  return out.join('\n');
}

const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');
const wrap = (x: string) => x.replace(/.{76}/g, '$&\r\n');
const fname = (n: string) => String(n).replace(/["\r\n]/g, '');

/** MIME body (everything after the To/Subject headers): plain text + HTML, plus attachments if any. */
export function mimeBody(e: EmailSpec, files: { name: string; type: string; data: Buffer }[] = []) {
  const alt = 'alt_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const altPart = `Content-Type: multipart/alternative; boundary="${alt}"\r\n\r\n`
    + `--${alt}\r\nContent-Type: text/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(b64(renderText(e)))}\r\n`
    + `--${alt}\r\nContent-Type: text/html; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(b64(renderHtml(e)))}\r\n--${alt}--`;
  if (!files.length) return `MIME-Version: 1.0\r\n${altPart}`;
  const mix = 'mix_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  let m = `MIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="${mix}"\r\n\r\n--${mix}\r\n${altPart}\r\n`;
  for (const f of files) m += `--${mix}\r\nContent-Type: ${f.type || 'application/octet-stream'}; name="${fname(f.name)}"\r\nContent-Disposition: attachment; filename="${fname(f.name)}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(f.data.toString('base64'))}\r\n`;
  return m + `--${mix}--`;
}

// ---------- the two emails ----------
const money = (n: any) => (+n ? '$' + Math.round(+n).toLocaleString('en-US') : '');
const cents = (n: any) => (+n ? '$' + (+n).toLocaleString('en-US', { minimumFractionDigits: +n % 1 ? 2 : 0, maximumFractionDigits: 2 }) : '');
const short = (n: any) => (+n >= 1000 ? '$' + (Math.round(+n / 100) / 10).toString().replace(/\.0$/, '') + 'K' : money(n));
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthLabel = (ym: string) => { const [y, m] = String(ym).split('-').map(Number); return y && m ? `${MONTHS[m - 1]} ${y}` : String(ym); };
const DOC_LABEL: Record<string, string> = { app: 'Signed application', dl: "Driver's license", vc: 'Voided check', stips: 'Stipulations' };

/** Lender submission ("📂 BUSINESS: $amount"), built from the deal row and its AI read. */
export function submissionEmail(d: any, l: any, docs: { doc_key?: string; file_name?: string }[]): { subject: string; spec: EmailSpec } {
  const ai = d.extra?.ai || {};
  const amt = short(d.amount);
  const pos = (Array.isArray(ai.positions) ? ai.positions : []).filter((p: any) => p?.lender);
  const nPos = pos.length || (+d.positions || 0);
  const since = d.tib_months ? (() => { const t = new Date(); t.setMonth(t.getMonth() - +d.tib_months); return `${String(t.getMonth() + 1).padStart(2, '0')}/${t.getFullYear()}`; })() : '';
  const where = [d.city, d.state].filter(Boolean).join(', ');
  const what = (d.industry || 'Small').trim();
  const subtitle = [`${what} business${d.state ? ' in ' + d.state : ''}${since ? ' since ' + since.slice(3) : ''}`, nPos ? `${nPos} open position${nPos > 1 ? 's' : ''}` : '']
    .filter(Boolean).join(', ') + '. Full file attached.';
  const bsDocs = docs.filter((x) => /^bs\d+$/.test(String(x.doc_key || '')));
  const byAcct = new Map<string, number>();
  for (const x of bsDocs) { const a = (x as any).extracted?.account || (x as any).extracted?.account_last4 || 'unknown'; byAcct.set(a, (byAcct.get(a) || 0) + 1); }
  const stmtDesc = byAcct.size <= 1
    ? (bsDocs.length ? [`${bsDocs.length} month${bsDocs.length > 1 ? 's' : ''} of bank statements`] : [])
    : [...byAcct].map(([a, n]) => `${n} month${n > 1 ? 's' : ''} Account ${a}`);
  const attached = [
    ...docs.filter((x) => DOC_LABEL[String(x.doc_key)]).map((x) => DOC_LABEL[String(x.doc_key)]),
    ...stmtDesc,
    ...docs.filter((x) => !DOC_LABEL[String(x.doc_key)] && !/^bs\d+$/.test(String(x.doc_key || ''))).map((x) => String(x.file_name || x.doc_key)),
  ];
  const months = (Array.isArray(ai.months) ? ai.months : []).filter((m: any) => m?.month && +m.total_deposits)
    .sort((a: any, b: any) => String(a.month).localeCompare(String(b.month)));
  const first = (l.contact || '').trim().split(/\s+/)[0];
  return {
    subject: `New submission: ${d.business}${amt ? ' - ' + amt : ''}`,
    spec: {
      kicker: 'Submission',
      title: `📂 ${String(d.business || '').toUpperCase()}${amt ? ': ' + amt : ''}`,
      subtitle,
      greeting: `Hi ${first || (l.name ? l.name + ' team' : 'team')},`,
      paragraphs: [`Could you review ${d.business} for ${String(d.use_of_funds || 'working capital').toLowerCase()}? The full file is attached.`],
      box: { title: 'Our ask', rows: [
        ...(amt ? [{ icon: '💰', label: 'Requested', value: money(d.amount) }] : []),
        { icon: '🎯', label: 'Use of funds', value: d.use_of_funds || 'Working capital' },
      ] },
      sections: [
        { icon: '🏠', title: 'Merchant', bullets: [
          `**Business:** ${[d.industry, where].filter(Boolean).join(', ') || d.business}`,
          ...(d.contact_name ? [`**Owner:** ${d.contact_name}`] : []),
          ...(since ? [`**In business since:** ${since} (${Math.floor(+d.tib_months / 12)}+ years)`] : []),
          ...(+d.fico ? [`**Credit:** ${d.fico}`] : []),
          ...(+d.monthly_revenue ? [`**Monthly revenue:** ${money(d.monthly_revenue)}`] : []),
        ] },
        { icon: '📈', title: 'Total deposits (including funding proceeds)', rows: months.map((m: any) => ({ label: monthLabel(m.month) + (m.partial ? ' (to date)' : ''), value: money(m.total_deposits) })) },
        { icon: '🧾', title: 'Positions', bullets: pos.map((p: any) => `**${p.lender}:** ${cents(p.amount)}${p.frequency && p.frequency !== 'other' ? ' ' + p.frequency : ''}`) },
        { icon: '📎', title: 'Attached', bullets: attached },
      ],
      steps: ['Send your best amount, term and payment', 'Tell us if you need anything else for a decision'],
      footer: 'Submitted by Allstate Fund Pros. Merchant information is confidential and shared for underwriting purposes only.',
    },
  };
}

const KICKER: Record<string, string> = { statements: 'Your funding file', renewal: 'Renewal check', followup: 'New look at your file',
  stage_docs: 'Your funding file', stage_ona: 'Your offer', stage_review: 'File under review', stage_accepted: 'Offer accepted', stage_funded: 'Funded' };
const HEAD: Record<string, string> = { statements: "Let's get your file moving", renewal: 'You may qualify for more', followup: "Let's take another look",
  stage_docs: "Let's finish your file", stage_ona: "Let's find a better fit", stage_review: 'Your file is in review', stage_accepted: 'Congratulations', stage_funded: 'Congratulations' };

/** A template email, exactly as it was approved. */
export const exactEmail = (subject: string, body: string): EmailSpec => ({ kicker: '', title: subject, greeting: '', paragraphs: [], exact: body });

/** Merchant follow-up written before the 12/23 templates (nurture): the Claude-written text inside the card, with the "What I need" box. */
export function merchantEmail(sequence: string, contactName: string, subject: string, body: string, now = new Date(), need?: string[]): EmailSpec {
  const first = String(contactName || '').trim().split(/\s+/)[0];
  const stage = /^stage_/.test(sequence);
  const seq = sequence === 'statements' || sequence === 'renewal' || stage ? sequence : 'followup';
  // drop the old sign-off ("Thanks,\nAlex\nAllStateFundPros") and the greeting; the card adds its own
  const lines = String(body || '').replace(/\r/g, '').trim().split('\n');
  while (lines.length && /^(thanks,?|thank you,?|best,?|alex|patrick( stuart)?|allstatefundpros|allstate fund pros|)$/i.test(lines[lines.length - 1].trim())) lines.pop();
  let text = lines.join('\n').trim();
  const g = text.match(/^(hi|hello|hey|dear)\b[^\n]*\n+/i);
  if (g) text = text.slice(g[0].length);
  const paragraphs = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  // last 3 full months + this month to date (New York time)
  const ny = new Date(now.toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const m0 = ny.getMonth();
  const mon = (k: number) => MONTHS[(m0 - k + 12) % 12].slice(0, 3);
  return {
    kicker: KICKER[seq], title: `💡 ${HEAD[seq]}${first ? ', ' + first : ''}`, subtitle: subject,
    greeting: `Hi ${first || 'there'},`, paragraphs,
    // stage emails: the box lists only the documents still missing (none = no box)
    box: stage ? { title: '📋 WHAT I NEED', rows: (need || []).map((x) => ({ icon: '📄', label: x, value: 'PDF or photo' })) } : { title: '📋 WHAT I NEED', rows: [
      { icon: '📄', label: `${mon(3)}–${mon(1)} statements`, value: 'PDF' },
      { icon: '📅', label: `${MONTHS[m0]} to date`, value: 'Screenshot OK' },
    ] },
    closing: stage && !(need || []).length ? 'Just reply here with any questions.' : 'Just reply here with the PDFs.',
  };
}
