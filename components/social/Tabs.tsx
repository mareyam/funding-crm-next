'use client';
import { useEffect, useState } from 'react';
import { WfModal } from '@/components/crm/WfModal';
import { HAS_COMMENTS, NETWORK_IDS, NETWORKS, type Media, type NetworkId } from '@/lib/social/networks';
import { Avatar, Logo, Thumb } from './bits';
import { day, people, socGet, socPost, time, type Account, type Board, type Row } from './client';

const Kpi = ({ a, b, c }: { a: string; b: string | number; c: string }) => <div className="card kpi"><small>{a}</small><b>{b}</b><span>{c}</span></div>;
const n0 = (n: number) => Math.round(n).toLocaleString('en-US');
const add = (rows: Row[], k: 'likes' | 'comments' | 'shares' | 'views') => { const v = rows.map((r) => r[k]).filter((x): x is number => x !== null); return v.length ? v.reduce((a, x) => a + x, 0) : null; };
const seen = (v: number | null) => (v === null ? '—' : n0(v));
const total = (r: Row) => (r.likes || 0) + (r.comments || 0) + (r.shares || 0), counted = (r: Row) => r.likes !== null || r.comments !== null || r.shares !== null;

/** Every picture and video used so far, ready to use again. */
export function Content({ b, use }: { b: Board; use: (m: Media) => void }) {
  const files = new Map<string, { m: Media; n: number }>();
  for (const p of Object.values(b.posts)) for (const m of p.media) { const o = files.get(m.path); if (o) o.n++; else files.set(m.path, { m, n: 1 }); }
  if (!files.size) return <div className="card empty">Pictures and videos from your posts and drafts show here, so you can use them again.</div>;
  return <div className="soc-lib">{[...files.values()].map(({ m, n }) => <div key={m.path} className="card"><Thumb m={m} size={170} /><div className="row" style={{ justifyContent: 'space-between', marginTop: 8 }}><span className="t2">In {people(n, 'post')}</span>{b.canPost ? <button className="btn sm" onClick={() => use(m)}>Use</button> : null}</div></div>)}</div>;
}

type C = { id: string; text: string; by: string; at: string; account: string; target: string; post: string; link: string };
export function Comments({ b, connect }: { b: Board; connect: () => void }) {
  const [d, setD] = useState<{ items: C[]; errors: string[] } | null>(null), [err, setErr] = useState(''), [on, setOn] = useState(''), [text, setText] = useState(''), [busy, setBusy] = useState(false), [done, setDone] = useState<Record<string, string>>({});
  const can = b.accounts.some((a) => a.status === 'connected' && HAS_COMMENTS.includes(a.network)), by = new Map(b.accounts.map((a) => [a.id, a]));
  useEffect(() => { if (!can) return; let live = true; socGet('?comments=1').then((j) => { if (live) setD(j); }).catch((e) => { if (live) setErr(e.message); }); return () => { live = false; }; }, [can]);
  const where = 'Comments work for Facebook, Instagram and Threads. TikTok, LinkedIn and X do not open theirs to this page.';
  if (!can) return <div className="card empty">{where}{b.canConnect ? <div style={{ marginTop: 10 }}><button className="btn" onClick={connect}>Connect an account</button></div> : null}</div>;
  const send = async (c: C) => { setBusy(true); setErr(''); try { await socPost('reply', { account: c.account, comment: c.id, text }); setDone({ ...done, [c.id]: text }); setOn(''); setText(''); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  return <div className="card">
    {err ? <div className="alert warn" role="alert"><span>{err}</span></div> : null}{d?.errors.map((e) => <div key={e} className="alert warn"><span>{e}</span></div>)}
    {!d && !err ? <p className="mute"><span className="spinner" />Reading the latest comments…</p> : d && !d.items.length ? <p className="mute" style={{ margin: 0 }}>No comments on your latest posts.</p> : d?.items.map((c) => { const a = by.get(c.account); return <div key={c.id} className="soc-com">{a ? <Avatar a={a} /> : <span />}<div>
      <div><b>{c.by}</b> <span className="t2">{day(c.at)}, {time(c.at)}</span></div><div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.text}</div>
      <div className="t2" style={{ margin: '4px 0' }}>On: {c.link ? <a href={c.link} target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>{c.post || 'the post'}</a> : c.post}</div>
      {done[c.id] ? <div className="msg out" style={{ width: 'fit-content' }}>{done[c.id]}<small>Your answer</small></div> : on === c.id ? <div className="row" style={{ alignItems: 'flex-end' }}><textarea className="soc-text" style={{ minHeight: 64, flex: 1 }} autoFocus aria-label="Your answer" value={text} onChange={(e) => setText(e.target.value)} /><button className="btn" onClick={() => setOn('')}>Cancel</button><button className="btn pri" disabled={busy || !text.trim()} onClick={() => send(c)}>{busy ? 'Posting…' : 'Post answer'}</button></div>
        : b.canPost ? <button className="btn sm" onClick={() => { setOn(c.id); setText(''); }}>Answer</button> : null}</div></div>; })}
    <p className="note">{where}</p></div>;
}

const RANGES = [[30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last year']] as const;
export function Statistics({ b, open }: { b: Board; open: (r: Row) => void }) {
  const [days, setDays] = useState(30), [now] = useState(() => Date.now()), by = new Map(b.accounts.map((a) => [a.id, a]));
  const rows = b.rows.filter((r) => r.status === 'published' && Date.parse(r.at) >= now - days * 86400_000), nets = b.accounts.map((a) => ({ a, r: rows.filter((x) => x.account === a.id) })).filter((x) => x.r.length || x.a.status === 'connected');
  const step = days === 30 ? 7 : days === 90 ? 14 : 30, bars = Array.from({ length: Math.floor(days / step) }, (_, i) => { const end = now - (Math.floor(days / step) - 1 - i) * step * 86400_000; return { l: new Date(end - step * 86400_000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), n: rows.filter((r) => Date.parse(r.at) > end - step * 86400_000 && Date.parse(r.at) <= end).length }; }), top = Math.max(1, ...bars.map((x) => x.n));
  const best = rows.filter((r) => total(r)).sort((x, y) => total(y) - total(x)).slice(0, 5);
  return <>
    <div className="row" style={{ marginBottom: 14 }}><div className="seg">{RANGES.map(([n, l]) => <button key={n} className={days === n ? 'on' : ''} onClick={() => setDays(n)}>{l}</button>)}</div></div>
    <div className="grid g4" style={{ marginBottom: 14 }}><Kpi a="Posts" b={n0(rows.length)} c="published" /><Kpi a="Likes" b={seen(add(rows, 'likes'))} c="on those posts" /><Kpi a="Comments" b={seen(add(rows, 'comments'))} c="on those posts" /><Kpi a="Shares" b={seen(add(rows, 'shares'))} c="where the network tells us" /></div>
    <div className="grid g2" style={{ marginBottom: 14 }}>
      <div className="card"><h2>Posts over time</h2>{rows.length ? <div className="vbars">{bars.map((x) => <div key={x.l}><b>{x.n || ''}</b><i style={{ height: `${(x.n / top) * 100}%` }} />{x.l}</div>)}</div> : <p className="mute">No posts in this time.</p>}</div>
      <div className="card"><h2 style={{ marginBottom: 8 }}>Best posts</h2>{best.length ? <div className="list">{best.map((r) => <div key={r.key} style={{ cursor: 'pointer' }} onClick={() => open(r)}><Thumb m={r.thumb} size={36} /><div style={{ flex: 1 }}><div className="t1" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.caption.slice(0, 90) || 'No text'}</div><div className="t2">{people(total(r), 'like')}, comments and shares together · {day(r.at)}</div></div>{r.account && by.get(r.account) ? <Logo n={by.get(r.account)!.network} size={20} /> : null}</div>)}</div> : <p className="mute">No likes, comments or shares yet.</p>}</div>
    </div>
    <div className="tw"><table className="stack"><thead><tr><th>Account</th><th className="num">Posts</th><th className="num">Likes</th><th className="num">Comments</th><th className="num">Shares</th><th className="num">Views</th></tr></thead><tbody>{nets.map(({ a, r }) => <tr key={a.id}><td><span className="row" style={{ gap: 12, flexWrap: 'nowrap' }}><Avatar a={a} size={28} />{a.name}</span></td><td className="num">{r.length}</td>{(['likes', 'comments', 'shares', 'views'] as const).map((k) => <td key={k} className="num">{seen(add(r, k))}</td>)}</tr>)}</tbody></table>{!nets.length ? <div className="empty">Connect an account to see its numbers.</div> : null}</div>
    <p className="note">— means the network does not give us that number. Numbers are read once a day, or when you press Refresh. X is only read when you press Refresh, because X charges for it. LinkedIn does not share numbers.</p></>;
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], PARTS: [string, number, number][] = [['Early morning, 12–6 AM', 0, 6], ['Morning, 6 AM–12 PM', 6, 12], ['Afternoon, 12–6 PM', 12, 18], ['Evening, 6 PM–12 AM', 18, 24]];
/** What works, worked out from your own posts. */
export function Intelligence({ b }: { b: Board }) {
  const rows = b.rows.filter((r) => r.status === 'published' && counted(r)), by = new Map(b.accounts.map((a) => [a.id, a]));
  if (rows.length < 10) return <div className="card empty">This compares your posts to find the days, times and kinds that get the most likes, comments and shares. It needs at least 10 published posts with numbers. You have {rows.length}.</div>;
  const group = (name: string, key: (r: Row) => string) => { const m = new Map<string, number[]>(); for (const r of rows) m.set(key(r), [...(m.get(key(r)) || []), total(r)]); return { name, list: [...m].filter(([, v]) => v.length >= 2).map(([k, v]) => ({ k, n: v.length, avg: v.reduce((a, x) => a + x, 0) / v.length })).sort((x, y) => y.avg - x.avg) }; };
  const gs = [group('Day', (r) => DAYS[new Date(r.at).getDay()]), group('Time of day', (r) => PARTS.find(([, f, t]) => new Date(r.at).getHours() >= f && new Date(r.at).getHours() < t)![0]), group('Kind of post', (r) => r.kind), group('Network', (r) => (r.account && by.get(r.account) ? NETWORKS[by.get(r.account)!.network].name : 'Other')), group('Length of text', (r) => (r.caption.length < 150 ? 'Short, under 150 characters' : r.caption.length < 600 ? 'Medium, 150 to 600' : 'Long, over 600'))];
  return <><div className="grid g2">{gs.map((g) => { const top = g.list[0]?.avg || 0; return <div key={g.name} className="card"><h2 style={{ marginBottom: 10 }}>{g.name}</h2>{g.list.length ? g.list.map((x) => <div key={x.k} className="hbar"><span>{x.k}<br /><small className="mute">{people(x.n, 'post')}</small></span><span className="tr"><i style={{ width: `${top ? (x.avg / top) * 100 : 0}%` }} /></span><span className="num">{x.avg.toFixed(1)}</span></div>) : <p className="mute">Not enough posts to compare.</p>}</div>; })}</div>
    <p className="note">Average likes, comments and shares per post, from {people(rows.length, 'post')}. Times are in your own time zone. A small number of posts can be luck, so treat it as a hint.</p></>;
}

const SETUP: Record<NetworkId, string[]> = {
  facebook: ['Create an app (type Business) and add “Facebook Login”.', 'For people outside your app’s team, Meta must approve: pages_show_list, pages_read_engagement, pages_manage_posts, pages_read_user_content, pages_manage_engagement.'],
  instagram: ['In the same Meta app, add “Instagram” and choose “API setup with Instagram login”. It has its own Instagram app ID and secret.', 'The Instagram account must be a business or creator account.'],
  threads: ['In the Meta app, add the use case “Access the Threads API”. It has its own Threads app ID and secret.'],
  tiktok: ['Create an app and add “Login Kit” and “Content Posting API” with Direct Post. Ask for user.info.basic, video.publish and video.list.', 'Until TikTok has audited the app, posts can only be private.'],
  linkedin: ['Create an app and add “Sign In with LinkedIn using OpenID Connect” and “Share on LinkedIn”. This posts to your own profile.', 'For the company page, also ask for the “Community Management API”. When LinkedIn approves it, set LINKEDIN_COMPANY_PAGES to 1.'],
  x: ['Create an app, set it to “Web App” with Read and write, and turn on OAuth 2.0.', 'X charges for its API per use.'],
};
/** Where accounts are connected. */
export function Accounts({ b, reload, say }: { b: Board; reload: () => Promise<void>; say: (note: string, err?: string) => void }) {
  const [off, setOff] = useState<Account | null>(null), [busy, setBusy] = useState(false), [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(location.origin), []);
  const waiting = off ? b.rows.filter((r) => r.account === off.id && r.status === 'scheduled').length : 0;
  const disconnect = async () => { setBusy(true); try { await socPost('disconnect', { account: off!.id }); await reload(); say(`${off!.name} is disconnected.`); } catch (e) { say('', (e as Error).message); } setBusy(false); setOff(null); };
  return <>
    {!b.canConnect ? <div className="alert acc"><span>Only an admin can connect or disconnect accounts.</span></div> : null}
    {!b.safe ? <div className="alert warn"><span>GOOGLE_TOKEN_KEY is missing in the server settings. It protects the connections, so nothing can be connected without it.</span></div> : null}
    <div className="soc-nets">{NETWORK_IDS.map((n) => { const N = NETWORKS[n], list = b.accounts.filter((a) => a.network === n && a.status !== 'disconnected'), missing = b.networks[n], ready = !missing.length && b.safe && !b.setup; return (
      <div key={n} className="card soc-net">
        <div className="top2"><Logo n={n} size={38} /><div style={{ flex: 1 }}><h2>{N.name}</h2><span className="t2">{N.connects}</span></div>
          {b.canConnect ? ready ? <a className={'btn' + (list.length ? '' : ' pri')} href={`/api/social/connect/${n}`}>{list.length ? (list.some((a) => a.status === 'expired') ? 'Connect again' : '+ Add') : 'Connect'}</a> : <button className="btn" disabled title={missing.length ? 'Follow the setup steps first' : undefined}>Connect</button> : null}</div>
        {list.map((a) => <div key={a.id} className="one"><Avatar a={a} /><div style={{ flex: 1 }}><b>{a.name}</b><div className="t2">{a.handle}</div>{a.status === 'expired' ? <div style={{ color: 'var(--bad)', fontSize: 13 }}>Connect again to keep posting. {a.error}</div> : <>
          {!a.renews && a.expires_at ? <div className="t2">Connect again by {day(a.expires_at)}</div> : null}{a.error ? <div style={{ color: 'var(--warn)', fontSize: 13 }}>Could not read its posts: {a.error}</div> : null}</>}</div>{b.canConnect ? <button className="btn sm" onClick={() => setOff(a)}>Disconnect</button> : null}</div>)}
        {b.canConnect ? <details><summary>{missing.length ? 'Not set up yet: show the steps' : 'Setup steps'}</summary><ol>
          <li>Open <a href={N.portal} target="_blank" rel="noreferrer" style={{ color: 'var(--acc)', textDecoration: 'underline' }}>{N.name}’s developer page</a>.</li>{SETUP[n].map((s) => <li key={s}>{s}</li>)}
          <li>Add this return address: <code>{origin}/auth/social/{n}/callback</code></li>
          <li>In Vercel → Settings → Environment Variables, add {N.env.map((k, i) => <span key={k}>{i ? ' and ' : ''}<code>{k}</code>{missing.includes(k) ? '' : ' ✓'}</span>)}, then redeploy.</li></ol></details> : null}
      </div>); })}</div>
    <p className="note">You sign in on the network’s own page. The CRM never sees your password. Connections are stored encrypted.</p>
    {off ? <WfModal title={`Disconnect ${off.name}?`} onClose={() => setOff(null)}><p style={{ margin: 0 }}>The CRM can no longer post to it.{waiting ? ` ${people(waiting, 'scheduled post')} to this account will not go out.` : ''} Posts that are already out stay on {NETWORKS[off.network].name}.</p><div className="mact"><button className="btn" onClick={() => setOff(null)}>Cancel</button><button className="btn" style={{ color: 'var(--bad)' }} disabled={busy} onClick={disconnect}>{busy ? 'Disconnecting…' : 'Disconnect'}</button></div></WfModal> : null}</>;
}
