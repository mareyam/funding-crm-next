'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useCrm } from '@/lib/crm/store';
import { Loading, PageHead, StageBadge } from '@/components/crm/ui';
import * as C from '@/lib/crm/calc';

// Eligibility rules (original rules()). Editing, switching, adding and deleting rules keep the original
// actions (data-act="rule", "rule-on", "rule-add", "rule-del"); results use the tested pre-screen in calc.ts.
function useSetupFlag(crm: any) {
  useEffect(() => {
    if (crm && !crm.S.setupFlags?.rules) crm.ui.setupFlag('rules');
  }, [crm]);
}

export function RulesPage() {
  const crm = useCrm();
  const router = useRouter();
  useSetupFlag(crm);
  if (!crm) return <Loading />;
  const S = crm.S as any;
  const od = S.deals.filter((d: any) => C.isOpen(S, d)), ps = od.map((d: any) => C.preScreen(S, d));
  const c = (k: string) => ps.filter((p: any) => p.key === k).length;
  const kpis: [string, number][] = [['Qualified for submission', c('Qualified')], ['Requires additional information', c('Needs information')], ['Requires manual review', c('Manual review')], ['Does not match requirements', c('Not eligible')]];
  // Inputs are uncontrolled (the original saves on change); the key resets them when the saved value changes.
  const sel = (r: any, k: string, items: (string | [string, string])[], label: string) => (
    <select key={k + r[k]} className="inp" data-act="rule" data-id={r.id} data-k={k} aria-label={label} defaultValue={r[k]}>
      {items.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{t}</option>; })}
    </select>
  );
  return (
    <main className="view">
      <PageHead crumb="Lending" title="Eligibility rules" sub="Your brokerage's pre-screen. It checks funding readiness before a file reaches a lender. Lenders still make the credit decision."
        actions={<button className="btn pri" data-act="rule-add">+ Add rule</button>} />
      <div className="grid g4" style={{ marginBottom: 14 }}>
        {kpis.map(([a, b]) => <div key={a} className="card kpi"><small>{a}</small><b>{b}</b><span>{'of ' + od.length + ' open deals'}</span></div>)}
      </div>
      <div className="tw">
        <table>
          <thead><tr><th>On</th><th>Rule</th><th>Applies to</th><th>When</th><th></th><th>Value</th><th>Then</th><th className="num">Open deals hit</th><th></th></tr></thead>
          <tbody>
            {S.rules.map((r: any) => (
              <tr key={r.id}>
                <td><button className={'toggle' + (r.on ? ' on' : '')} data-act="rule-on" data-id={r.id} aria-label="Toggle" aria-pressed={r.on ? 'true' : 'false'} /></td>
                <td><input key={'n' + r.name} className="inp" style={{ width: '100%', minWidth: 200 }} defaultValue={r.name} data-act="rule" data-id={r.id} data-k="name" aria-label="Rule name" /></td>
                <td>{sel(r, 'product', ['All products', ...crm.c.PRODUCTS], 'Applies to')}</td>
                <td>{sel(r, 'field', Object.entries(C.RFIELDS) as [string, string][], 'Field')}</td>
                <td>{sel(r, 'op', C.OPS, 'Operator')}</td>
                <td><input key={'v' + r.value} className="inp" style={{ width: 130 }} defaultValue={r.value} data-act="rule" data-id={r.id} data-k="value" aria-label="Value" disabled={r.op === 'is missing'} /></td>
                <td>{sel(r, 'then', C.THEN, 'Then')}</td>
                <td className="num">{od.filter((d: any) => C.ruleHit(r, d)).length}</td>
                <td><button className="btn sm ghost" data-act="rule-del" data-id={r.id} aria-label="Delete rule">✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">{S.rules.filter((r: any) => r.on).length} of {S.rules.length} rules active. Every deal page shows its pre-screen result.</p>
      <div className="tw" style={{ marginTop: 14 }}>
        <div style={{ padding: '14px 16px 6px' }}><h2>Open deals by result</h2></div>
        <table className="stack">
          <thead><tr><th>Deal</th><th>Stage</th><th>Result</th><th>Rules hit</th></tr></thead>
          <tbody>
            {od.map((d: any, i: number) => (
              <tr key={d.id} className="lk" onClick={() => router.push(`/deals/${encodeURIComponent(d.id)}`)}>
                <td><div className="t1">{d.business}</div><div className="t2">{d.id} · {d.product}</div></td>
                <td><StageBadge crm={crm} id={d.stage} /></td>
                <td><span className={'badge ' + ps[i].cls}>{ps[i].verdict}</span></td>
                <td className="t2">{ps[i].hits.map((h: any) => h.name).join('; ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
