'use client';
import './social.css';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { WfModal } from '@/components/crm/WfModal';
import { NETWORK_IDS, NETWORKS, textFor, type Media, type NetworkId } from '@/lib/social/networks';
import { Avatar, Logo, Preview } from './bits';
import { localInput, people, day, socGet, socPost, time, type Board, type Draft, type Row } from './client';
import { Composer } from './Composer';
import { canEdit, Planner, StatusTag, type Act } from './Planner';
import { Accounts, Comments, Content, Intelligence, Statistics } from './Tabs';

const TABS = [['sheet', 'Sheet Posts'], ['planner', 'Planner'], ['content', 'Content'], ['comments', 'Comments'], ['statistics', 'Statistics'], ['intelligence', 'Social Intelligence'], ['settings', 'Settings']] as const;
type Tab = (typeof TABS)[number][0];
const EMPTY: Draft = { caption: '', captions: {}, options: {}, media: [], accounts: [], at: '' };

/** The whole social media page. inside = shown as a section of Marketing. */
export function SocialMedia({ inside }: { inside?: boolean }) {
  const [b, setB] = useState<Board | null>(null), [tab, setTab] = useState<Tab>('sheet'), [err, setErr] = useState(''), [note, setNote] = useState(''), [draft, setDraft] = useState<Draft | null>(null), [seen, setSeen] = useState<string | null>(null), [busy, setBusy] = useState(false), [gone, setGone] = useState<string[] | null>(null);
  const load = useCallback(async () => setB(await socGet()), []);
  const say = useCallback((n: string, e = '') => { setNote(n); setErr(e); }, []);
  useEffect(() => { load().catch((e) => setErr(e.message)); }, [load]);
  useEffect(() => { // back from a network's sign-in screen
    const q = new URLSearchParams(location.search), t = TABS.find(([k]) => k === q.get('tab'))?.[0], c = q.get('connected') as NetworkId;
    if (t) setTab(t); if (q.get('error')) setErr(q.get('error')!); if (c && NETWORKS[c]) setNote(`${NETWORKS[c].name} is connected.`);
    if (q.get('error') || c) history.replaceState(null, '', location.pathname + (t ? `?tab=${t}` : ''));
  }, []);
  // while something is on its way out, look again every 10 seconds
  const going = !!b?.rows.some((r) => r.status === 'publishing'), canPost = !!b?.canPost;
  useEffect(() => { if (!going) return; const t = setInterval(() => { (canPost ? socPost('continue') : Promise.resolve()).catch(() => {}).then(load).catch(() => {}); }, 10_000); return () => clearInterval(t); }, [going, canPost, load]);
  const run = async (f: () => Promise<string | void>) => { setBusy(true); say(''); try { const n = await f(); await load(); if (n) setNote(n); } catch (e) { setErr((e as Error).message); await load().catch(() => {}); } setBusy(false); };

  const live = b?.accounts.filter((a) => a.status === 'connected') || [];
  const draftOf = (r: Row, same: boolean): Draft => { const p = r.post ? b!.posts[r.post] : null; return p ? { ...(same ? { id: p.id } : {}), caption: p.caption, captions: p.captions, options: p.options, media: p.media, accounts: same ? p.accounts : p.accounts.filter((x) => live.some((a) => a.id === x)), at: same && p.scheduled_at ? localInput(p.scheduled_at) : '' } : { ...EMPTY, caption: r.caption }; };
  const act: Act = {
    open: (r) => setSeen(r.key), edit: (r) => { setSeen(null); setDraft(draftOf(r, true)); }, copy: (r) => { setSeen(null); setDraft(draftOf(r, false)); }, create: (at) => setDraft({ ...EMPTY, accounts: live.length === 1 ? [live[0].id] : [], at: at ? localInput(at) : '' }),
    retry: (r) => { setSeen(null); run(async () => { await socPost('retry', { target: r.target }); }); }, unschedule: (posts) => { setSeen(null); run(async () => `${people((await socPost('unschedule', { posts })).n, 'post')} moved back to drafts.`); }, remove: (posts) => { setSeen(null); setGone(posts); },
  };
  const go = (t: Tab) => { setTab(t); say(''); }, H = inside ? 'h2' : 'h1', row = seen ? b?.rows.find((r) => r.key === seen) : null;
  const page = <>
    <div className="soc-bar"><H>{inside ? 'Social media' : 'Social Planner'}</H><div className="soc-tabs">{TABS.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)}>{l}</button>)}</div>
      <div className="row">{inside ? <Link className="btn ghost" href="/social-media">Open full page</Link> : null}{b?.canPost && live.some((a) => a.network !== 'linkedin') ? <button className="btn" disabled={busy} title="Read the latest posts and numbers from your accounts" onClick={() => run(async () => { const r = await socPost('sync'); if (r.errors.length) throw new Error(r.errors.join(' ')); return 'Up to date.'; })}>{busy ? <span className="spinner" style={{ margin: 0 }} /> : '↻'} Refresh</button> : null}
        <button className="btn" onClick={() => go('settings')}>+ Socials</button>{b?.canPost ? <button className="btn pri" disabled={!!b.setup} onClick={() => act.create()}>+ New Post</button> : null}</div></div>
    {b?.setup ? <div className="alert warn"><span>{b.setup}</span></div> : null}
    {err ? <div className="alert warn" role="alert"><span>{err}</span><button className="btn sm ghost" aria-label="Close" onClick={() => setErr('')}>✕</button></div> : null}{note ? <div className="alert good" role="status"><span>{note}</span><button className="btn sm ghost" aria-label="Close" onClick={() => setNote('')}>✕</button></div> : null}
    {b ? b.accounts.filter((a) => a.status === 'expired').map((a) => tab !== 'settings' ? <div key={a.id} className="alert warn"><span>{NETWORKS[a.network].name} needs you to connect {a.name} again.</span><button className="btn sm" onClick={() => go('settings')}>Open settings</button></div> : null) : null}
    {b ? <NetworkBar accounts={b.accounts} go={() => go('settings')} /> : null}
    {!b ? err ? <button className="btn" onClick={() => { setErr(''); load().catch((e) => setErr(e.message)); }}>Try again</button> : <div className="mute"><span className="spinner" />Loading…</div>
      : tab === 'sheet' ? <SheetPosts say={say} accounts={b.accounts} /> : tab === 'planner' ? <Planner b={b} act={act} /> : tab === 'content' ? <Content b={b} use={(m: Media) => setDraft({ ...EMPTY, media: [m] })} /> : tab === 'comments' ? <Comments b={b} connect={() => go('settings')} />
        : tab === 'statistics' ? <Statistics b={b} open={act.open} /> : tab === 'intelligence' ? <Intelligence b={b} /> : <Accounts b={b} reload={load} say={say} />}

    {row && b ? <Details r={row} b={b} act={act} close={() => setSeen(null)} resolve={(posted) => run(async () => { await socPost('resolve', { target: row.target, posted }); })} /> : null}
    {draft && b ? <Composer start={draft} accounts={b.accounts} onClose={() => setDraft(null)} onConnect={() => { setDraft(null); go('settings'); }} onDone={(m) => { setDraft(null); setTab('planner'); run(async () => m); }} /> : null}
    {gone ? <WfModal title={`Delete ${people(gone.length, 'post')}?`} onClose={() => setGone(null)}><p style={{ margin: 0 }}>{gone.length === 1 ? 'It goes' : 'They go'} away on every account {gone.length === 1 ? 'it was' : 'they were'} planned for, and will not go out.</p><div className="mact"><button className="btn" onClick={() => setGone(null)}>Cancel</button><button className="btn" style={{ color: 'var(--bad)' }} onClick={() => { const posts = gone; setGone(null); run(async () => `${people((await socPost('delete', { posts })).n, 'post')} deleted.`); }}>Delete</button></div></WfModal> : null}
  </>;
  return inside ? <section>{page}</section> : <main className="view" style={{ maxWidth: 'none' }}>{page}</main>;
}

type SheetPost = { row: number; date: string; title: string; content: string; image: string; status: string; image2: string; image3: string; image4: string };

function NetworkBar({ accounts, go }: { accounts: Board['accounts']; go: () => void }) {
  return <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
    {NETWORK_IDS.map((n) => {
      const connected = accounts.filter((a) => a.network === n && a.status === 'connected');
      const expired = accounts.filter((a) => a.network === n && a.status === 'expired');
      const ok = connected.length > 0;
      return <button key={n} className="card" onClick={go} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', cursor: 'pointer', border: ok ? '1px solid var(--good)' : '1px solid var(--border)', opacity: ok ? 1 : 0.6 }}>
        <Logo n={n} size={22} />
        <span style={{ fontWeight: 600, fontSize: 13 }}>{NETWORKS[n].name}</span>
        {ok ? <span style={{ color: 'var(--good)', fontSize: 12, fontWeight: 700 }}>● Connected</span>
          : expired.length ? <span style={{ color: 'var(--bad)', fontSize: 12, fontWeight: 700 }}>● Expired</span>
          : <span style={{ color: 'var(--mute)', fontSize: 12 }}>Not connected</span>}
      </button>;
    })}
  </div>;
}

function SheetPosts({ say, accounts }: { say: (n: string, e?: string) => void; accounts: Board['accounts'] }) {
  const [posts, setPosts] = useState<SheetPost[]>([]), [loading, setLoading] = useState(true), [err, setErr] = useState(''), [approving, setApproving] = useState<number | null>(null), [expanded, setExpanded] = useState<number | null>(null);
  const load = useCallback(async () => { setLoading(true); setErr(''); try { const r = await (await fetch('/api/social/sheet')).json(); if (r.error) throw new Error(r.error); setPosts(r.posts || []); } catch (e) { setErr((e as Error).message); } setLoading(false); }, []);
  useEffect(() => { load(); }, [load]);

  const approve = async (p: SheetPost) => {
    setApproving(p.row);
    try {
      const r = await fetch('/api/social/sheet', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ row: p.row }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Failed');
      say('Post approved — ready to publish to your connected accounts.');
      await load();
    } catch (e) { say('', (e as Error).message); }
    setApproving(null);
  };

  const driveThumb = (url: string) => {
    const m = url.match(/\/d\/([A-Za-z0-9_-]+)/);
    return m ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w300` : '';
  };

  const connected = accounts.filter((a) => a.status === 'connected');

  if (loading) return <div className="mute"><span className="spinner" />Loading sheet posts…</div>;
  if (err) return <div className="alert warn"><span>{err}</span><button className="btn sm" onClick={load}>Try again</button></div>;
  if (!posts.length) return <div className="empty">No posts in the Google Sheet.</div>;

  return <>
    <div style={{ marginBottom: 12, display: 'flex', gap: 8, alignItems: 'center' }}>
      <span style={{ fontWeight: 600 }}>{posts.length} posts from Google Sheet</span>
      <span className="mute">·</span>
      <span className="mute">{posts.filter((p) => p.status === 'Approved').length} approved, {posts.filter((p) => p.status === 'Pending').length} pending</span>
      <span style={{ marginLeft: 'auto' }}><button className="btn sm" onClick={load}>↻ Refresh</button></span>
    </div>

    {!connected.length ? <div className="alert warn" style={{ marginBottom: 16 }}><span>No social accounts connected. Connect your accounts in Settings to post.</span></div> : null}

    <div className="tw"><table className="stack soc-t">
      <thead><tr>
        <th style={{ width: 90 }}>Date</th>
        <th>Title</th>
        <th>Content</th>
        <th style={{ width: 80 }}>Image</th>
        <th style={{ width: 90 }}>Status</th>
        <th style={{ width: 80 }}>Images 2-4</th>
        <th style={{ width: 100 }}>Action</th>
      </tr></thead>
      <tbody>{posts.map((p) => {
        const isExpanded = expanded === p.row;
        const imgs = [p.image2, p.image3, p.image4].filter(Boolean);
        return <tr key={p.row} style={p.status === 'Approved' ? { opacity: 0.7 } : undefined}>
          <td>{p.date}</td>
          <td style={{ fontWeight: 600, fontSize: 13 }}>{p.title}</td>
          <td>
            <button className="cap" onClick={() => setExpanded(isExpanded ? null : p.row)} style={{ textAlign: 'left', maxWidth: 350 }}>
              {isExpanded ? p.content : p.content.replace(/\s+/g, ' ').slice(0, 120) + (p.content.length > 120 ? '…' : '')}
            </button>
          </td>
          <td>{p.image ? <a href={p.image} target="_blank" rel="noreferrer"><img src={driveThumb(p.image)} alt="" style={{ width: 60, height: 60, objectFit: 'cover', borderRadius: 6 }} /></a> : <span className="mute">—</span>}</td>
          <td><span className={'soc-st ' + (p.status === 'Approved' ? 'good' : p.status === 'Posted' ? 'acc' : '')}>{p.status || 'Pending'}</span></td>
          <td><div style={{ display: 'flex', gap: 4 }}>{imgs.map((url, i) => <a key={i} href={url} target="_blank" rel="noreferrer"><img src={driveThumb(url)} alt="" style={{ width: 32, height: 32, objectFit: 'cover', borderRadius: 4 }} /></a>)}{!imgs.length && <span className="mute">—</span>}</div></td>
          <td>{p.status !== 'Approved' && p.status !== 'Posted' ? <button className="btn sm pri" disabled={approving === p.row} onClick={() => approve(p)}>{approving === p.row ? '…' : '💵 Approve'}</button> : <span style={{ color: 'var(--good)', fontWeight: 600, fontSize: 12 }}>✓ Approved</span>}</td>
        </tr>;
      })}</tbody>
    </table></div>
  </>;
}

function Details({ r, b, act, close, resolve }: { r: Row; b: Board; act: Act; close: () => void; resolve: (posted: boolean) => void }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [close]);
  const p = r.post ? b.posts[r.post] : null, a = b.accounts.find((x) => x.id === r.account), others = p ? b.rows.filter((x) => x.post === r.post && x.key !== r.key && x.account) : [];
  const nums = ([['Likes', r.likes], ['Comments', r.comments], ['Shares', r.shares], ['Views', r.views]] as [string, number | null][]).filter(([, v]) => v !== null);
  return <><button className="soc-shade" aria-label="Close" onClick={close} /><aside className="soc-side" role="dialog" aria-modal="true" aria-label="Post details">
    <header><h2>Post details</h2><button className="btn sm ghost" aria-label="Close" onClick={close} autoFocus>✕</button></header>
    <section><div className="row" style={{ marginBottom: 12 }}>{r.link ? <a className="btn" href={r.link} target="_blank" rel="noreferrer">Open on {a ? NETWORKS[a.network].name : 'the network'} ↗</a> : null}{b.canPost ? <>{canEdit(r) ? <button className="btn" onClick={() => act.edit(r)}>Edit</button> : null}<button className="btn" onClick={() => act.copy(r)}>{r.own ? 'Duplicate' : 'Use the text again'}</button>{r.status === 'failed' && r.target ? <button className="btn pri" onClick={() => act.retry(r)}>Try again</button> : null}</> : null}</div>
      <StatusTag s={r.status} /><div className="mute" style={{ marginTop: 8 }}>{day(r.at)}, {time(r.at)}{p?.by ? ` · by ${p.by}` : ''}{!r.own ? ' · posted on the network itself' : ''}</div>
      {r.error ? <div className="alert warn" style={{ margin: '12px 0 0' }}><span>{r.error}</span>{r.status === 'unsure' && b.canPost ? <div className="row"><button className="btn sm" onClick={() => resolve(true)}>It is there</button><button className="btn sm" onClick={() => resolve(false)}>It is not there</button></div> : null}</div> : null}
      {others.length ? <div style={{ marginTop: 12 }}><span className="t2">Also for</span><div className="row" style={{ marginTop: 6, gap: 14 }}>{others.map((x) => { const o = b.accounts.find((y) => y.id === x.account); return o ? <button key={x.key} className="soc-dots" style={{ width: 'auto' }} aria-label={`Open the ${NETWORKS[o.network].name} post`} onClick={() => act.open(x)}><Avatar a={o} size={28} /></button> : null; })}</div></div> : null}</section>
    {nums.length ? <div className="soc-nums">{nums.map(([l, v]) => <div key={l}><b>{v!.toLocaleString('en-US')}</b><small>{l}</small></div>)}</div> : null}
    <section><h3 style={{ marginBottom: 10 }}>Post preview</h3><Preview key={r.key} a={a || { network: 'facebook', name: 'No account chosen', handle: '', avatar_url: '' }} text={p && a ? textFor(a.network, p) : r.caption} media={p ? p.media : r.thumb ? [r.thumb] : []} /></section>
  </aside></>;
}
