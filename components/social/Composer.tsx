'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { WfModal } from '@/components/crm/WfModal';
import { NETWORKS, problems, textFor, textLength, type NetworkId, type TikTokOptions } from '@/lib/social/networks';
import { Avatar, Logo, Preview, Thumb } from './bits';
import { localInput, people, socGet, socPost, STATUS, upload, type Account, type Draft } from './client';

/** Write a post, choose where it goes, see it, then save, schedule or post it. */
export function Composer({ start, accounts, onClose, onDone, onConnect }: { start: Draft; accounts: Account[]; onClose: () => void; onDone: (msg: string) => void; onConnect: () => void }) {
  const [d, setD] = useState(start), [tab, setTab] = useState<NetworkId | 'all'>('all'), [see, setSee] = useState(''), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [ask, setAsk] = useState<'now' | 'close' | null>(null), [over, setOver] = useState(false);
  const [now, setNow] = useState(() => Date.now()), file = useRef<HTMLInputElement>(null), dirty = d !== start;
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 20_000); return () => clearInterval(t); }, []);
  const set = (x: Partial<Draft>) => setD((o) => ({ ...o, ...x }));
  const live = accounts.filter((a) => a.status !== 'disconnected'), chosen = live.filter((a) => d.accounts.includes(a.id)), nets = [...new Set(chosen.map((a) => a.network))];
  const at = tab !== 'all' && nets.includes(tab) ? tab : 'all', own = at !== 'all' && d.captions[at] !== undefined, text = at === 'all' ? d.caption : textFor(at, d);
  const write = (v: string) => (at === 'all' ? set({ caption: v }) : set({ captions: { ...d.captions, [at]: v } }));
  const why = useMemo(() => chosen.map((a) => ({ a, p: [...(a.status === 'expired' ? [`${a.name} needs to be connected again.`] : []), ...problems(a.network, textFor(a.network, d), d.media, d.options[a.id])] })).filter((x) => x.p.length), [chosen, d]);
  const list = [...new Set(why.flatMap((x) => x.p))], empty = !d.caption.trim() && !d.media.length && !Object.values(d.captions).some((x) => x?.trim());
  const shown = chosen.find((a) => a.id === see) || chosen[0], late = !!d.at && Date.parse(d.at) <= now;
  const close = () => (dirty && !busy ? setAsk('close') : busy ? null : onClose());

  const add = async (files: File[]) => {
    setErr(''); setBusy('upload');
    for (const f of files.slice(0, 20 - d.media.length)) { try { const m = await upload(f); setD((o) => ({ ...o, media: [...o.media, m] })); } catch (e) { setErr((e as Error).message); } }
    setBusy('');
  };
  const send = async (when: 'draft' | 'now' | 'schedule') => {
    setAsk(null); setErr(''); setBusy(when);
    try {
      const media = d.media.map((m) => ({ ...m, url: undefined })); // the link is only for the preview
      await socPost('save', { ...d, media, when, at: when === 'schedule' ? new Date(d.at).toISOString() : undefined });
      onDone(when === 'draft' ? 'Draft saved.' : when === 'now' ? 'Sent to the networks. The list shows how each one went.' : 'Scheduled.');
    } catch (e) { setErr((e as Error).message); setBusy(''); }
  };
  const move = (i: number, by: number) => { const m = [...d.media], [x] = m.splice(i, 1); m.splice(i + by, 0, x); set({ media: m }); };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={d.id ? 'Edit post' : 'New post'} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) add([...e.dataTransfer.files]); }}>
      <div className="soc-new" style={over ? { outline: '3px dashed var(--acc)' } : undefined}>
        <header><h2 style={{ fontSize: 18 }}>{d.id ? 'Edit post' : 'New post'}</h2><button className="btn ghost" aria-label="Close" onClick={close}>✕</button></header>
        <div className="soc-two">
          <div>
            <h3>Post to</h3>
            {live.length ? <div className="soc-who-to">{live.map((a) => <button key={a.id} type="button" className={'soc-acc' + (d.accounts.includes(a.id) ? ' on' : '')} aria-pressed={d.accounts.includes(a.id)} disabled={a.status !== 'connected' && !d.accounts.includes(a.id)} title={a.status === 'expired' ? 'Connect this account again first' : undefined}
              onClick={() => set({ accounts: d.accounts.includes(a.id) ? d.accounts.filter((x) => x !== a.id) : [...d.accounts, a.id] })}><Avatar a={a} size={28} />{a.name}</button>)}</div>
              : <div className="alert acc"><span>No account is connected yet. You can still write and save a draft.</span><button className="btn sm" onClick={onConnect}>Connect an account</button></div>}
            <h3>Text</h3>
            {nets.length > 1 || nets.some((n) => d.captions[n] !== undefined) ? <div className="soc-tabs" style={{ marginBottom: 8 }}><button className={at === 'all' ? 'on' : ''} onClick={() => setTab('all')}>All networks</button>{nets.map((n) => <button key={n} className={at === n ? 'on' : ''} onClick={() => setTab(n)}>{NETWORKS[n].name}{d.captions[n] !== undefined ? ' •' : ''}</button>)}</div> : null}
            <textarea className="soc-text" aria-label="Text of the post" value={text} placeholder="What do you want to say?" onChange={(e) => write(e.target.value)} />
            {own ? <p className="note" style={{ margin: '4px 0' }}>{NETWORKS[at].name} has its own text. <button className="btn sm ghost" onClick={() => { const c = { ...d.captions }; delete c[at]; set({ captions: c }); }}>Use the text for all networks</button></p> : null}
            <div className="row" style={{ gap: 14, marginTop: 6 }}>{(at === 'all' ? nets : [at]).map((n) => { const len = textLength(n, textFor(n, d)); return <span key={n} className="t2" style={{ display: 'inline-flex', gap: 5, alignItems: 'center', ...(len > NETWORKS[n].max ? { color: 'var(--bad)', fontWeight: 700 } : {}) }}><Logo n={n} size={16} />{len.toLocaleString('en-US')} / {NETWORKS[n].max.toLocaleString('en-US')}</span>; })}</div>
            <h3>Pictures and video</h3>
            <input ref={file} type="file" multiple hidden accept="image/*,video/mp4,video/quicktime" onChange={(e) => { const f = [...(e.target.files || [])]; e.target.value = ''; add(f); }} />
            <div className="soc-files">
              {d.media.map((m, i) => <div key={m.path}><Thumb m={m} size={84} /><button aria-label="Remove" title="Remove" onClick={() => set({ media: d.media.filter((x) => x.path !== m.path) })}>✕</button>
                {d.media.length > 1 ? <span className="row" style={{ gap: 2, justifyContent: 'center' }}><button className="btn sm ghost" disabled={!i} aria-label="Move earlier" onClick={() => move(i, -1)}>‹</button><button className="btn sm ghost" disabled={i === d.media.length - 1} aria-label="Move later" onClick={() => move(i, 1)}>›</button></span> : null}</div>)}
              {d.media.length < 20 ? <button type="button" className="soc-add" disabled={!!busy} onClick={() => file.current?.click()}>{busy === 'upload' ? <><span className="spinner" style={{ margin: 0 }} />Uploading…</> : '+ Add or drop files'}</button> : null}
            </div>
            <p className="note">Pictures, or MP4 and MOV video. Up to 50 MB each.</p>
            {chosen.filter((a) => a.network === 'tiktok').map((a) => <TikTok key={a.id} a={a} o={d.options[a.id] || {}} seconds={d.media[0]?.duration || 0} set={(o) => set({ options: { ...d.options, [a.id]: o } })} />)}
            <h3>When</h3>
            <div className="row"><input type="datetime-local" className="inp" aria-label="Date and time to post" value={d.at} min={localInput(new Date(now))} onChange={(e) => set({ at: e.target.value })} />{d.at ? <button className="btn sm ghost" onClick={() => set({ at: '' })}>Clear</button> : null}
              <span className="t2">{d.at ? `Your time (${Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' ')}). Goes out within 5 minutes of it.` : 'Empty: post it now, or keep it as a draft.'}</span></div>
          </div>
          <div>
            <h3>Preview</h3>
            {chosen.length > 1 ? <div className="soc-who-to" style={{ marginBottom: 12 }}>{chosen.map((a) => <button key={a.id} className={'soc-acc' + (shown?.id === a.id ? ' on' : '')} style={{ padding: 5 }} aria-label={`Preview on ${NETWORKS[a.network].name}`} onClick={() => setSee(a.id)}><Avatar a={a} size={28} /></button>)}</div> : null}
            {shown ? <Preview key={shown.id} a={shown} text={textFor(shown.network, d)} media={d.media} /> : <Preview a={{ network: 'facebook', name: 'Your page', handle: '', avatar_url: '' }} text={d.caption} media={d.media} />}
            {list.length && !empty ? <div className="alert warn" style={{ marginTop: 14, display: 'block' }}><b>Before it can go out</b><ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{list.map((x) => <li key={x}>{x}</li>)}</ul></div> : null}
          </div>
        </div>
        <footer>
          {err ? <span role="alert" style={{ color: 'var(--bad)', marginRight: 'auto', maxWidth: 560 }}>{err}</span> : null}
          <button className="btn" disabled={!!busy || empty} onClick={() => send('draft')}>{busy === 'draft' ? 'Saving…' : 'Save draft'}</button>
          {d.at ? <button className="btn pri" disabled={!!busy || !chosen.length || !!list.length || late} title={late ? 'Choose a time in the future' : undefined} onClick={() => send('schedule')}>{busy === 'schedule' ? 'Scheduling…' : 'Schedule'}</button>
            : <button className="btn pri" disabled={!!busy || !chosen.length || !!list.length} onClick={() => setAsk('now')}>{busy === 'now' ? <><span className="spinner" />{STATUS.publishing[0]}</> : 'Post now'}</button>}
        </footer>
      </div>
      {ask === 'now' ? <WfModal title={`Post to ${people(chosen.length, 'account')} now?`} onClose={() => setAsk(null)}><p style={{ margin: 0 }}>Everyone who follows {chosen.map((a) => `${a.name} (${NETWORKS[a.network].name})`).join(', ')} can see it right away.</p><div className="mact"><button className="btn" onClick={() => setAsk(null)}>Cancel</button><button className="btn pri" onClick={() => send('now')}>Post now</button></div></WfModal> : null}
      {ask === 'close' ? <WfModal title="Close without saving?" onClose={() => setAsk(null)}><p style={{ margin: 0 }}>Your changes to this post will be lost.</p><div className="mact"><button className="btn" onClick={() => setAsk(null)}>Keep writing</button><button className="btn" style={{ color: 'var(--bad)' }} onClick={onClose}>Close</button></div></WfModal> : null}
    </div>
  );
}

const PRIVACY: Record<string, string> = { PUBLIC_TO_EVERYONE: 'Everyone', MUTUAL_FOLLOW_FRIENDS: 'Friends', FOLLOWER_OF_CREATOR: 'Followers', SELF_ONLY: 'Only me' };
type Creator = { name: string; privacy: string[]; noComment: boolean; noDuet: boolean; noStitch: boolean; maxSeconds: number };
/** TikTok's rules for posting from another app: nothing may be chosen in advance, and these questions must be shown. */
function TikTok({ a, o, set, seconds }: { a: Account; o: TikTokOptions; set: (o: TikTokOptions) => void; seconds: number }) {
  const [c, setC] = useState<Creator | null>(null), [err, setErr] = useState('');
  useEffect(() => { let on = true; socGet('?creator=' + a.id).then((j) => { if (on) setC(j); }).catch((e) => { if (on) setErr(e.message); }); return () => { on = false; }; }, [a.id]);
  const box = (k: keyof TikTokOptions, label: string, off = false) => <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', opacity: off ? 0.5 : 1 }}><input type="checkbox" checked={!!o[k] && !off} disabled={off} onChange={(e) => set({ ...o, [k]: e.target.checked })} />{label}</label>;
  return (
    <div className="card" style={{ marginTop: 14, padding: 14 }}>
      <b>TikTok: {c?.name || a.name}</b>
      {err ? <p role="alert" style={{ color: 'var(--bad)', margin: '6px 0 0' }}>{err}</p> : !c ? <p className="mute" style={{ margin: '6px 0 0' }}><span className="spinner" />Asking TikTok what this account can do…</p> : <>
        <div className="row" style={{ margin: '10px 0', gap: 14 }}><label className="row">Who can see it <select className="inp" value={o.privacy || ''} onChange={(e) => set({ ...o, privacy: e.target.value })}><option value="" disabled>Choose</option>{c.privacy.map((p) => <option key={p} value={p} disabled={p === 'SELF_ONLY' && !!o.commercial && !!o.branded}>{PRIVACY[p] || p}</option>)}</select></label></div>
        <div className="row" style={{ gap: 16 }}>Allow: {box('comment', 'Comments', c.noComment)}{box('duet', 'Duet', c.noDuet)}{box('stitch', 'Stitch', c.noStitch)}</div>
        <div style={{ marginTop: 10 }}>{box('commercial', 'This video promotes a brand, product or service')}</div>
        {o.commercial ? <div className="row" style={{ gap: 16, margin: '8px 0 0 22px' }}>{box('ownBrand', 'Your brand')}{box('branded', 'Branded content (someone else’s)')}<span className="t2">{o.branded ? 'Will be labelled “Paid partnership”.' : o.ownBrand ? 'Will be labelled “Promotional content”.' : 'Choose one or both.'}</span></div> : null}
        {seconds && seconds > c.maxSeconds ? <p style={{ color: 'var(--bad)', margin: '8px 0 0' }}>This video is {Math.round(seconds)} seconds. TikTok allows this account {c.maxSeconds}.</p> : null}
        <p className="note">By posting, you agree to TikTok’s {o.commercial && o.branded ? <><a href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>Branded Content Policy</a> and </> : null}<a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noreferrer" style={{ textDecoration: 'underline' }}>Music Usage Confirmation</a>. It can take a few minutes to show.</p>
      </>}
    </div>
  );
}
