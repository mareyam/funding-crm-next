'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCrm } from '@/lib/crm/store';
import { Loading, PageHead } from '@/components/crm/ui';

// Setup guide (original setup()). "Start"/"Review" and "Mark done" keep the original actions.
export function SetupPage() {
  const crm = useCrm();
  if (!crm) return <Loading />;
  const S = crm.S as any;
  const isSample = (d: any) => { const n = +String(d.id).split('-')[1]; return n >= 1015 && n <= 1050; };
  const steps: [string, string, boolean, string, string][] = [
    ['Name your workspace', 'Put your company name on the CRM.', S.settings.company !== 'Allstate Fund Pros CRM', 'settings', 'workspace'],
    ['Add your team', 'Add the people who work deals, and remove the sample names.', !!(S.setupFlags.team || S.team.some((u: any) => !/^u[1-4]$/.test(u.id))), 'settings', 'workspace'],
    ['Add your lenders', 'Enter the lenders you actually submit to, with their guidelines.', S.lenders.some((l: any) => !/^LN\d+$/.test(l.id)), 'lenders', ''],
    ['Set your products and checklists', 'Choose which documents each product needs.', !!S.setupFlags.products, 'settings', 'products'],
    ['Review the eligibility rules', 'Make the pre-screen match how you work.', !!S.setupFlags.rules, 'rules', ''],
    ['Mark the services you use', 'Tell the CRM which phone, email and e-sign services you have.', Object.values(S.integrations).some(Boolean), 'settings', 'integrations'],
    ['Remove the sample data', 'Clear the made-up deals, leads and lenders.', !!S.setupFlags.cleared || !S.deals.some(isSample), 'settings', 'workspace'],
    ['Import your leads', 'Bring in your existing leads from a spreadsheet (CSV).', !!S.setupFlags.imported, 'settings', 'import'],
    ['Download your first backup', 'Your data lives in this browser. Keep a copy.', !!S.lastBackup, 'settings', 'import'],
  ];
  const done = steps.filter((s) => s[2]).length;
  return (
    <main className="view">
      <PageHead crumb="Workspace" title="Setup guide" sub="Get Allstate Fund Pros CRM ready for real work." />
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}><b>{done} of {steps.length} done</b><span className="t2">{Math.round(done / steps.length * 100)}%</span></div>
        <div className="prog"><i style={{ width: done / steps.length * 100 + '%' }} /></div>
      </div>
      <div className="card list">{steps.map(([t, d, ok, h, tab], i) => (
        <div key={t} style={{ alignItems: 'center' }}>
          <span className={'check' + (ok ? ' on' : '')} aria-hidden="true">{ok ? '✓' : ''}</span>
          <div style={{ flex: 1 }}><div className="t1" style={ok ? { color: 'var(--mute)' } : undefined}>{i + 1}. {t}</div><div className="t2">{d}</div></div>
          {i === 1 && !ok ? <button className="btn sm" data-act="setup-flag" data-v="team">Mark done</button> : null}
          {i === 3 && !ok ? <button className="btn sm" data-act="setup-flag" data-v="products">Mark done</button> : null}
          <button className={'btn sm' + (ok ? '' : ' pri')} data-act="set-go2" data-h={h} data-v={tab}>{ok ? 'Review' : 'Start'}</button>
        </div>
      ))}</div>
    </main>
  );
}
