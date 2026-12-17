/* eslint-disable @typescript-eslint/no-explicit-any */

// where a submission's status comes from: the lender's own email (Gmail), the old sheet import, or a person
export const statusSource = (s: any): 'gmail' | 'sheet' | 'manual' => (s.gmailStatus && s.gmailStatus === s.status ? 'gmail' : s.sheetRow != null ? 'sheet' : 'manual');
export function SourceTag({ s }: { s: any }) {
  const k = statusSource(s);
  const t = k === 'gmail' ? { label: '✓ Gmail', c: '#22c55e', tip: `Confirmed by the lender's email${s.gmail?.subject ? ': ' + s.gmail.subject : ''}` }
    : k === 'sheet' ? { label: 'Sheet', c: '#f59e0b', tip: 'Came from the old Google Sheet import, not confirmed by Gmail' }
    : { label: 'Manual', c: '#94a3b8', tip: 'Set by hand in the CRM, not confirmed by Gmail' };
  return <span title={t.tip} style={{ display: 'inline-block', marginTop: 4, fontSize: 11, fontWeight: 600, color: t.c, border: `1px solid ${t.c}66`, borderRadius: 999, padding: '1px 7px', whiteSpace: 'nowrap' }}>{t.label}</span>;
}
export function SentProof({ s }: { s: any }) {
  return s.sentProof ? <span title="Our email to this lender is in Gmail Sent" style={{ fontSize: 11, color: '#22c55e', whiteSpace: 'nowrap' }}>✓ Sent {new Date(s.sentProof.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span> : null;
}
