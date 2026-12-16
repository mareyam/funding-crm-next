// Tags that say where a deal came from and where its newest data came in from (Google Sheet, Gmail, Jotform).
const COL: Record<string, [string, string]> = { Sheet: ['#dcfce7', '#15803d'], Gmail: ['#fee2e2', '#b91c1c'], Jotform: ['#ffedd5', '#c2410c'], CRM: ['#e5e7eb', '#374151'] };
export function originOf(d: any): string {
  const r = String(d?.ref || '');
  if (/^GS-/i.test(r)) return 'Sheet';
  if (/^JF-/i.test(r) || /jotform/i.test(String(d?.source || ''))) return 'Jotform';
  if (/^(GM|gmail)/i.test(r)) return 'Gmail';
  return 'CRM';
}
const when = (iso: string) => { const t = Date.parse(iso); if (!t) return ''; const d = new Date(t);
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); };
const pill = (bg: string, fg: string) => ({ background: bg, color: fg, padding: '1px 7px', borderRadius: 999, marginLeft: 4, fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap' as const });
export function SourceTags({ d }: { d: any }) {
  const o = originOf(d), li = d?.lastIn;
  return <>
    <span style={pill(...COL[o])} title={`Deal created from ${o === 'CRM' ? 'the CRM' : o}`}>{o === 'CRM' ? 'Added in CRM' : `From ${o}`}</span>
    {li?.by ? <span style={pill(...(COL[li.by] || COL.CRM))} title={`Newest data came in from ${li.by}${li.what ? ': ' + li.what : ''}`}>↻ {li.by} · {when(li.at)}</span> : null}
  </>;
}
