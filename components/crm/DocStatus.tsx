'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Application documents tag: 3 bank statements + 1 signed application (user, 12/18).
// Uses the check Claude saved from the emails (deal.docCheck); for deals not checked yet it falls back to the
// document checklist (statements counted, signature shown as "not checked").

export function docState(d: any) {
  if (d?.docCheck) return { statements: d.docCheck.statements as number, signed: d.docCheck.signedApp ? 'yes' : 'no', missing: d.docCheck.missing as string[], complete: !!d.docCheck.complete, checked: true };
  const docs = d?.docs || {};
  const statements = Object.keys(docs).filter((k) => /^bs\d+$/.test(k) && docs[k]).length;
  const signed: string = docs.app ? 'unknown' : 'no';
  const missing: string[] = [];
  if (statements < 3) missing.push(`${3 - statements} bank statement${3 - statements === 1 ? '' : 's'}`);
  if (signed !== 'yes') missing.push(signed === 'no' ? 'signed application' : 'signature not checked yet');
  return { statements, signed, missing, complete: false, checked: false };
}

export function DocTag({ d, small }: { d: any; small?: boolean }) {
  if (!d) return null;
  const s = docState(d);
  const ok = s.complete;
  const color = ok ? 'var(--good)' : 'var(--warn)';
  const title = ok ? 'All application documents received' : `Missing: ${s.missing.join('; ')}${s.checked ? '' : ' (from the checklist; Claude checks the next application email)'}`;
  return (
    <span title={title} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: small ? 12 : 13, color, whiteSpace: 'nowrap' }}>
      <span>Statements {Math.min(s.statements, 3)}/3</span>
      <span>·</span>
      <span>Signed app {s.signed === 'yes' ? '✓' : s.signed === 'no' ? '✗' : '?'}</span>
    </span>
  );
}

/** Find the CRM deal for a business name (Gmail cards only have the name). */
const norm = (s: string) => String(s || '').toUpperCase().replace(/\b(LLC|INC|CORP|CO|PC|THE|DBA)\b/g, '').replace(/[^A-Z0-9]/g, '');
export function dealByName(deals: any[], name: string) {
  // "PARKS ELECTRICAL & CONTROLS (JUSTIN M PARKS)": try the name, then the part outside / inside the brackets
  const tries = [name, name.replace(/\(.*?\)/g, ' '), ...(name.match(/\(([^)]+)\)/g) || []).map((x) => x.slice(1, -1))];
  for (const t of tries) { const d = matchOne(deals, t); if (d) return d; }
  return null;
}
function matchOne(deals: any[], name: string) {
  const k = norm(name);
  if (k.length < 4) return null;
  const hit = deals.filter((d) => { const b = norm(d.business); return b === k || (b.length > 6 && (b.includes(k) || k.includes(b))); });
  return hit.sort((a, b) => (a.stage === 'ARC' ? 1 : 0) - (b.stage === 'ARC' ? 1 : 0) || (b.created || 0) - (a.created || 0))[0] || null;
}
