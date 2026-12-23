'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Claude underwriting verdict, saved on the deal (extra.ai.uw) each time Claude reads an application email.
const money = (n: any) => (typeof n === 'number' && isFinite(n) ? '$' + Math.round(n).toLocaleString('en-US') : '—');
const LABEL: Record<string, [string, string]> = {
  fundable: ['Fundable', 'var(--good)'], borderline: ['Borderline', 'var(--warn)'], decline: ['Likely decline', 'var(--bad, #d9534f)'], pending: ['Waiting for bank statements', 'var(--mute, #888)'],
};

export function UwBadge({ d }: { d: any }) {
  const u = d?.ai?.uw;
  if (!u) return null;
  const [t, c] = LABEL[u.decision] || LABEL.pending;
  return <span className="badge" style={{ color: c, borderColor: c }} title={(u.reasons || []).join(' · ')}>✦ {t}{u.grade ? ` · ${u.grade}` : ''}</span>;
}

export function UwCard({ d }: { d: any }) {
  const u = d?.ai?.uw;
  if (!u) return (
    <div className="card"><h2 style={{ marginBottom: 6 }}>✦ Claude underwriting</h2>
      <p className="mute" style={{ margin: 0 }}>Not run yet. It runs automatically when an application or bank statements arrive by email (Jotform or Gmail). Deals from before 12/18 get it with their next application email.</p></div>
  );
  const [t, c] = LABEL[u.decision] || LABEL.pending;
  return (
    <div className="card"><div className="hd"><h2>✦ Claude underwriting</h2><span className="t2">{new Date(u.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span></div>
      <div style={{ fontSize: 20, fontWeight: 700, color: c, margin: '4px 0 10px' }}>{t}{u.grade ? <span style={{ fontSize: 14, marginLeft: 8 }}>Grade {u.grade}</span> : null}</div>
      {u.basis ? <p style={{ margin: '0 0 10px', color: 'var(--warn)' }}>⚠ {u.basis}. The others could not be read.</p> : null}
      {u.decision !== 'pending' ? (
        <dl className="kv" style={{ gridTemplateColumns: '150px minmax(0,1fr)', marginBottom: 10 }}>
          <dt>Ask lenders for</dt><dd><b>{money(u.amount)}</b></dd>
          <dt>Most likely to fund</dt><dd>{money(u.maxAdvance)}</dd>
          <dt>Term</dt><dd>{u.termMonths ? `${u.termMonths} months` : '—'}{u.factor ? ` · factor ~${u.factor}` : ''}</dd>
          <dt>Daily payment (est.)</dt><dd>{money(u.daily)}</dd>
        </dl>
      ) : null}
      {u.reasons?.length ? <><b style={{ fontSize: 13 }}>Why</b><ul style={{ margin: '4px 0 10px 18px', padding: 0 }}>{u.reasons.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></> : null}
      {u.conditions?.length ? <><b style={{ fontSize: 13 }}>Lenders will ask for</b><ul style={{ margin: '4px 0 10px 18px', padding: 0 }}>{u.conditions.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul></> : null}
      {u.next ? <p style={{ margin: 0 }}><b>Next step:</b> {u.next}</p> : null}
      <p className="mute" style={{ margin: '8px 0 0', fontSize: 12 }}>Estimate from the application and bank statements. Lenders make the final decision.</p>
    </div>
  );
}
