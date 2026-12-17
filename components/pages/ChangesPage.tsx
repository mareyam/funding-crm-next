'use client';
// Version control: what changed in the CRM, newest first, each with its GitHub link.
import { PageHead } from '@/components/crm/ui';
import { CHANGES, REPO } from '@/lib/crm/changelog';

const day = (s: string) => new Date(s + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export function ChangesPage() {
  return (
    <main className="view">
      <PageHead crumb="Version control" title="Version control" sub="Every change to the CRM, newest first"
        actions={<a className="btn sm" href={`${REPO}/commits/main`} target="_blank" rel="noreferrer">All changes on GitHub ↗</a>} />
      <div style={{ display: 'grid', gap: 12, maxWidth: 900 }}>
        {CHANGES.map((c, i) => (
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
      </div>
    </main>
  );
}
