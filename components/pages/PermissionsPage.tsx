'use client';
import { useCallback, useEffect, useState } from 'react';
import { PageHead } from '@/components/crm/ui';
import { useSession } from '@/components/auth/SessionProvider';
import { canPermissions, roleName, ROLES } from '@/lib/crm/access';

type Person = { id: string; name: string; email: string | null; access: string; color: string; login: boolean };
type Line = { id: number; at: string; kind: string; deal_code: string | null; detail: string; actor: { name: string } | null };
const KINDS: [string, string][] = [['', 'Everything'], ['role', 'Roles'], ['stage', 'Stages'], ['owner', 'Owners'], ['note', 'Notes'], ['submission', 'Submissions']];

// Who has which role (info@ and christine@ only; the server and the database check it too), and who did what.
export function PermissionsPage() {
  const ses = useSession(), ok = canPermissions(ses);
  const [d, setD] = useState<{ me: string; people: Person[]; log: Line[] } | null>(null);
  const [err, setErr] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(''), [kind, setKind] = useState('');
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/permissions', { cache: 'no-store' }), j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setD(j);
    } catch (e) { setErr((e as Error).message || 'Could not load the team.'); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (ok) load(); }, [ok, load]);

  const give = async (p: Person, access: string) => {
    if (!confirm(`Change ${p.name} (${p.email || 'no login yet'}) from ${roleName(p.access)} to ${roleName(access)}?`)) return;
    setBusy(p.id); setErr(''); setNote('');
    try {
      const r = await fetch('/api/permissions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ member: p.id, access }) }), j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setNote(`${p.name} is now ${roleName(access)}. They see the change when they reload the page.`);
      await load();
    } catch (e) { setErr((e as Error).message); }
    setBusy('');
  };

  if (!ok) return <main className="view"><PageHead crumb="Workspace" title="Permissions" sub="Only info@ and christine@ can open this page." /></main>;
  const log = (d?.log || []).filter((l) => !kind || l.kind === kind);
  return (
    <main className="view">
      <PageHead crumb="Workspace" title="Permissions" sub="Who can see and do what. Only info@ and christine@ see this page." />
      {err ? <div className="alert warn"><div>{err}</div></div> : null}
      {note ? <div className="alert ok"><div>{note}</div></div> : null}
      <div className="tw" style={{ marginBottom: 14 }}>
        <div style={{ padding: '14px 16px 6px' }}><h2>Team</h2></div>
        <table className="stack">
          <thead><tr><th>Person</th><th>Email</th><th>Role</th></tr></thead>
          <tbody>{d ? d.people.map((p) => (
            <tr key={p.id}>
              <td className="t1">{p.name}{p.id === d.me ? ' (you)' : ''}</td>
              <td>{p.email || <span className="mute">No login yet</span>}</td>
              <td><select className="inp" aria-label={`Role for ${p.name}`} value={p.access} disabled={!!busy} onChange={(e) => give(p, e.target.value)}>
                {ROLES.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select></td>
            </tr>
          )) : <tr><td colSpan={3} className="empty">{err ? 'Not loaded.' : 'Loading the team…'}</td></tr>}</tbody>
        </table>
        <p className="note" style={{ padding: '0 16px 12px' }}>Anyone who joins later starts as a Sales Rep and sees only their own deals.</p>
      </div>
      <div className="tw" style={{ marginBottom: 14 }}>
        <div style={{ padding: '14px 16px 6px' }}><h2>What each role can do</h2></div>
        <table className="stack">
          <thead><tr><th>Role</th><th>Can</th><th>Cannot</th></tr></thead>
          <tbody>{ROLES.map((r) => <tr key={r.id}><td className="t1">{r.name}</td><td>{r.can}</td><td className="t2">{r.cannot}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="tw">
        <div className="row" style={{ padding: '14px 16px 6px', justifyContent: 'space-between' }}>
          <h2>Who did what</h2>
          <select className="inp" aria-label="Show" value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </div>
        <table className="stack">
          <thead><tr><th>When</th><th>Who</th><th>What</th><th>Deal</th><th>Details</th></tr></thead>
          <tbody>{log.length ? log.map((l) => (
            <tr key={l.id}>
              <td className="t2" style={{ whiteSpace: 'nowrap' }}>{new Date(l.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td>
              <td>{l.actor?.name || 'System'}</td>
              <td><span className="badge">{(KINDS.find((k) => k[0] === l.kind)?.[1] || l.kind).replace(/s$/, '')}</span></td>
              <td>{l.deal_code ? <a href={`/deals/${encodeURIComponent(l.deal_code)}`}>{l.deal_code}</a> : ''}</td>
              <td style={{ overflowWrap: 'anywhere' }}>{l.detail}</td>
            </tr>
          )) : <tr><td colSpan={5} className="empty">Nothing recorded yet. Changes are recorded from the day this page went live.</td></tr>}</tbody>
        </table>
      </div>
    </main>
  );
}
