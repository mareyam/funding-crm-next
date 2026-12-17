'use client';
// Version control: what changed in the CRM, newest first, each with its GitHub link.
import { useEffect, useState } from 'react';
import { pager, usePager } from '@/components/crm/Pager';
import { PageHead } from '@/components/crm/ui';
import { CHANGES, REPO } from '@/lib/crm/changelog';

const day = (s: string) => new Date(s + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

type Commit = { sha: string; msg: string; date: string; who: string };
// every commit since the repo started, read live from GitHub (public repo), newest first
function useHistory() {
  const [list, setList] = useState<Commit[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    (async () => {
      const api = REPO.replace('https://github.com/', 'https://api.github.com/repos/');
      const out: Commit[] = [];
      for (let page = 1; page <= 10; page++) {
        const r = await fetch(`${api}/commits?sha=main&per_page=100&page=${page}`);
        if (!r.ok) throw new Error(r.status === 403 ? 'GitHub is busy (rate limit). Try again in a few minutes.' : `GitHub error ${r.status}`);
        const j = await r.json();
        out.push(...j.map((c: any) => ({ sha: c.sha, msg: String(c.commit?.message || ''), date: String(c.commit?.author?.date || ''), who: String(c.commit?.author?.name || '') })));
        if (j.length < 100) break;
      }
      setList(out);
    })().catch((e) => setErr(e.message));
  }, []);
  return { list, err };
}

export function ChangesPage() {
  const { list, err } = useHistory();
  const pgA = usePager(25), pgB = usePager(25);
  const byDay = new Map<string, Commit[]>();
  for (const c of list || []) { const k = c.date.slice(0, 10); byDay.set(k, [...(byDay.get(k) || []), c]); }
  return (
    <main className="view">
      <PageHead crumb="Version control" title="Version control" sub="Every change to the CRM, newest first"
        actions={<a className="btn sm" href={`${REPO}/commits/main`} target="_blank" rel="noreferrer">All changes on GitHub ↗</a>} />
      <div style={{ display: 'grid', gap: 12, maxWidth: 900 }}>
        {pager(pgA, CHANGES).items.map((c, i) => (
          <div key={i} className="card" style={{ margin: 0, padding: '14px 18px' }}>
            <div className="row" style={{ alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
              <span className="badge">{day(c.date)}</span>
              <b style={{ fontSize: 16, flex: 1 }}>{c.title}</b>
              {c.commits.map((h) => <a key={h} className="btn sm" href={`${REPO}/commit/${h}`} target="_blank" rel="noreferrer">GitHub {h} ↗</a>)}
            </div>
            {c.before ? <p className="mute" style={{ margin: '8px 0 4px', fontSize: 14 }}><b>Before:</b> {c.before}</p> : null}
            <ul style={{ margin: '6px 0 0', paddingLeft: 20, lineHeight: 1.6 }}>
              {c.what.map((w) => <li key={w}>{w}</li>)}
            </ul>
          </div>
        ))}
        {pager(pgA, CHANGES).bar}
      </div>
      <h2 style={{ margin: '28px 0 4px' }}>Full GitHub history</h2>
      <p className="mute" style={{ margin: '0 0 12px' }}>Every change since the start of the project{list ? ` · ${list.length} changes` : ''}, newest first.</p>
      {err ? <p className="mute">{err} <a href={`${REPO}/commits/main`} target="_blank" rel="noreferrer">Open on GitHub ↗</a></p>
        : !list ? <p className="mute">Loading from GitHub…</p>
        : <div style={{ display: 'grid', gap: 12, maxWidth: 900 }}>
          {pager(pgB, [...byDay]).items.map(([k, cs]) => (
            <div key={k} className="card" style={{ margin: 0, padding: '12px 18px' }}>
              <div className="row" style={{ gap: 10, alignItems: 'baseline' }}><span className="badge">{day(k)}</span><span className="mute">{cs.length} change{cs.length === 1 ? '' : 's'}</span></div>
              <ul style={{ margin: '8px 0 0', paddingLeft: 0, listStyle: 'none', lineHeight: 1.5 }}>
                {cs.map((c) => (
                  <li key={c.sha} className="row" style={{ gap: 10, alignItems: 'baseline', padding: '4px 0', borderTop: '1px solid var(--line, #eee)' }}>
                    <a className="btn sm" href={`${REPO}/commit/${c.sha}`} target="_blank" rel="noreferrer" style={{ fontFamily: 'monospace' }}>{c.sha.slice(0, 7)} ↗</a>
                    <span style={{ flex: 1 }}>{c.msg.split('\n')[0]}</span>
                    <span className="mute" style={{ whiteSpace: 'nowrap' }}>{new Date(c.date).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {pager(pgB, [...byDay]).bar}
        </div>}
    </main>
  );
}
