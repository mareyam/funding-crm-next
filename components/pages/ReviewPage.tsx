'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { pager, usePager } from '@/components/crm/Pager';
import { useCallback, useEffect, useState } from 'react';
import { useCrm } from '@/lib/crm/store';
import { Loading, PageHead } from '@/components/crm/ui';

// Email review queue: Claude's suggestions from Gmail. Approve applies the change in the CRM (and the
// audit log); Dismiss drops it. Nothing changes without a person's click.
const KIND: Record<string, string> = { task: 'Task', stage: 'Stage change', offer: 'Offer', files: 'Documents', new_lead: 'New lead' };

function detail(s: any, crm: any) {
  const p = s.payload || {};
  switch (s.kind) {
    case 'task': return `${p.title || ''}${p.due_days != null ? ` · due in ${p.due_days} day${+p.due_days === 1 ? '' : 's'}` : ''}`;
    case 'stage': return `Move to ${(crm.S.stages.find((x: any) => x.id === p.stage) || {}).name || p.stage}`;
    case 'offer': return `${p.lender || ''} · $${Number(p.amount || 0).toLocaleString()}${p.factor ? ` · factor ${p.factor}` : ''}${p.term ? ` · ${p.term} days` : ''}${p.points != null ? ` · ${p.points} pts` : ''}`;
    case 'files': return (p.docs || []).map((k: string) => crm.c.DOCS[k] || k).join(', ');
    case 'new_lead': return [p.business, p.name, p.email, p.phone].filter(Boolean).join(' · ');
    default: return '';
  }
}

export function ReviewPage() {
  const crm = useCrm();
  const [list, setList] = useState<any[] | null>(null);
  const pg = usePager();
  const [owner, setOwner] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    const r = await fetch('/api/claude/suggestions', { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setList([]); setNote(j?.error?.message || 'Could not load suggestions.'); return; }
    setList(j.suggestions || []); setOwner(!!j.owner);
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!crm) return <Loading />;

  const scan = async () => {
    setBusy('scan'); setNote('Claude is reading new emails. This can take a minute...');
    const r = await fetch('/api/claude/suggestions', { method: 'POST' });
    const j = await r.json().catch(() => ({}));
    setBusy('');
    if (!r.ok) { setNote(j?.error?.message || 'Could not check emails.'); return; }
    setNote(j.message || `Checked ${j.scanned} email${j.scanned === 1 ? '' : 's'}: ${j.added} suggestion${j.added === 1 ? '' : 's'}.`);
    load();
  };
  const decide = async (s: any, status: 'approved' | 'dismissed') => {
    setBusy(s.id);
    if (status === 'approved') {
      const problem = crm.ui.applySuggestion(s);
      if (problem) { setBusy(''); setNote(`Not applied: ${problem}. You can dismiss it instead.`); return; }
    }
    const r = await fetch('/api/claude/suggestions', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: s.id, status }) });
    const j = await r.json().catch(() => ({}));
    setBusy('');
    setNote(r.ok ? (status === 'approved' ? 'Applied and saved to the audit log.' : 'Dismissed.') : (j?.error?.message || 'Could not save.'));
    setList((l) => (l || []).filter((x) => x.id !== s.id));
  };

  return (
    <main className="view">
      <PageHead crumb={<Link href="/intake">Intake</Link>} title="Email review"
        sub="Claude reads emails matched from Gmail and suggests updates. Nothing changes until you approve it. Approved changes go in the audit log."
        actions={owner ? <button className="btn pri" onClick={scan} disabled={busy === 'scan'}>{busy === 'scan' ? 'Checking...' : '✦ Check new emails'}</button> : undefined} />
      {note ? <p className="t2" style={{ margin: '0 0 12px' }}>{note}</p> : null}
      {list === null ? <Loading /> : (
        <div className="tw">
          <table className="stack">
            <thead><tr><th>Suggestion</th><th>For</th><th>From the email</th><th></th></tr></thead>
            <tbody>
              {list.length ? pager(pg, list).items.map((s) => (
                <tr key={s.id}>
                  <td><div className="t1">{KIND[s.kind] || s.kind}: {s.summary}</div><div className="t2">{detail(s, crm)}</div></td>
                  <td>{s.deal ? <Link href={`/deals/${s.deal.code}`}>{s.deal.business}<div className="t2">{s.deal.code}</div></Link> : s.lead ? <span>{s.lead.business}<div className="t2">{s.lead.code}</div></span> : <span className="t2">New</span>}</td>
                  <td><div>{s.email_subject}</div><div className="t2">{s.email_from}</div></td>
                  <td><div className="row" style={{ flexWrap: 'nowrap' }}>
                    <button className="btn sm pri" disabled={!!busy} onClick={() => decide(s, 'approved')}>Approve</button>
                    <button className="btn sm" disabled={!!busy} onClick={() => decide(s, 'dismissed')}>Dismiss</button>
                  </div></td>
                </tr>
              )) : <tr><td colSpan={4} className="t2">No suggestions waiting.{owner ? ' Use “Check new emails” after Gmail has synced.' : ''}</td></tr>}
            </tbody>
          </table>
          {pager(pg, list).bar}
        </div>
      )}
    </main>
  );
}
