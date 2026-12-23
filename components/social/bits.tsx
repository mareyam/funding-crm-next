'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { LOGOS } from '@/lib/social/logos';
import { NETWORKS, type Media, type NetworkId } from '@/lib/social/networks';
import type { Account } from './client';

export function Logo({ n, size = 16, plain }: { n: NetworkId; size?: number; plain?: boolean }) {
  const ig = n === 'instagram' ? 'linear-gradient(45deg,#f9a13a,#e1306c 50%,#8a3ab9)' : NETWORKS[n].color;
  return <span className="soc-logo" role="img" aria-label={NETWORKS[n].name} title={NETWORKS[n].name} style={{ width: size, height: size, background: plain ? 'none' : ig, borderRadius: plain ? 0 : '50%' }}>
    <svg viewBox="0 0 24 24" width={plain ? size : size * 0.58} height={plain ? size : size * 0.58} fill={plain ? 'currentColor' : '#fff'} aria-hidden><path d={LOGOS[n]} /></svg></span>;
}
/** The account's picture with the network's logo in the corner. */
export function Avatar({ a, size = 32 }: { a: Pick<Account, 'network' | 'name' | 'avatar_url'>; size?: number }) {
  const [bad, setBad] = useState('');
  return (
    <span className="soc-av" style={{ width: size, height: size }} title={`${a.name} · ${NETWORKS[a.network].name}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {a.avatar_url && bad !== a.avatar_url ? <img src={a.avatar_url} alt="" referrerPolicy="no-referrer" onError={() => setBad(a.avatar_url)} /> : <b style={{ fontSize: size * 0.42 }}>{a.name.trim().charAt(0).toUpperCase() || '?'}</b>}
      <Logo n={a.network} size={Math.round(size * 0.5)} />
    </span>
  );
}
export function Thumb({ m, size = 42 }: { m: { url?: string; type: 'image' | 'video' } | null; size?: number }) {
  if (!m?.url) return null;
  return <span className="soc-thumb" style={{ width: size, height: size }}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {m.type === 'video' ? <><video src={m.url + '#t=0.1'} muted preload="metadata" /><i aria-label="Video">▶</i></> : <img src={m.url} alt="" loading="lazy" referrerPolicy="no-referrer" />}</span>;
}
/** A small menu under a button. Closes on a click outside or Esc. */
export function Pop({ label, title, className = 'btn', right, children }: { label: ReactNode; title: string; className?: string; right?: boolean; children: (close: () => void) => ReactNode }) {
  const [at, setAt] = useState<{ top?: number; bottom?: number; left?: number; right?: number } | null>(null), box = useRef<HTMLSpanElement>(null), btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!at) return;
    const out = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setAt(null); }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setAt(null); btn.current?.focus(); } };
    // the menu is fixed to the screen so a scrolling table cannot cut it off; scrolling the page closes it
    const gone = (e: Event) => { if (!box.current?.contains(e.target as Node)) setAt(null); };
    document.addEventListener('mousedown', out); document.addEventListener('keydown', esc); document.addEventListener('scroll', gone, true);
    return () => { document.removeEventListener('mousedown', out); document.removeEventListener('keydown', esc); document.removeEventListener('scroll', gone, true); };
  }, [at]);
  const open = () => { const r = btn.current!.getBoundingClientRect(), up = r.bottom + 300 > innerHeight && r.top > 320; setAt({ ...(up ? { bottom: innerHeight - r.top + 4 } : { top: r.bottom + 4 }), ...(right ? { right: Math.max(8, innerWidth - r.right) } : { left: Math.max(8, Math.min(r.left, innerWidth - 270)) }) }); };
  return <span ref={box} className="soc-pop"><button ref={btn} type="button" className={className} aria-label={title} title={title} aria-expanded={!!at} onClick={() => (at ? setAt(null) : open())}>{label}</button>
    {at ? <div className="soc-menu" style={at}>{children(() => setAt(null))}</div> : null}</span>;
}
/** How the post looks on the network (close to it, not exact). */
export function Preview({ a, text, media }: { a: Pick<Account, 'network' | 'name' | 'handle' | 'avatar_url'>; text: string; media: (Pick<Media, 'type'> & { url?: string })[] }) {
  const [i, setI] = useState(0), m = media[Math.min(i, media.length - 1)], ig = a.network === 'instagram', first = ig || a.network === 'tiktok', who = a.network === 'facebook' || a.network === 'linkedin' ? a.name : a.handle || a.name;
  const pic = m ? <div className="soc-pic">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {m.type === 'video' ? <video key={m.url} src={m.url} controls muted /> : <img src={m.url} alt="" referrerPolicy="no-referrer" />}
    {media.length > 1 ? <><button type="button" disabled={i <= 0} onClick={() => setI(i - 1)} aria-label="Previous picture">‹</button><button type="button" disabled={i >= media.length - 1} onClick={() => setI(i + 1)} aria-label="Next picture">›</button><em>{Math.min(i, media.length - 1) + 1}/{media.length}</em></> : null}
  </div> : null;
  const words = text ? <div className="soc-words">{ig ? <b>{who} </b> : null}{text.split(/((?<![\p{L}\p{N}_&/])[#@][\p{L}\p{N}_.]+|https?:\/\/\S+)/u).map((p, k) => (k % 2 ? <span key={k} style={{ color: 'var(--acc)' }}>{p}</span> : p))}</div> : null;
  return <div className="soc-prev"><div className="soc-who"><Avatar a={a} size={34} /><div><b>{who}</b><small>{NETWORKS[a.network].name}</small></div></div>{first ? <>{pic}{words}</> : <>{words}{pic}</>}{!text && !m ? <p className="mute" style={{ padding: '6px 14px 16px', margin: 0 }}>Your post shows here.</p> : null}</div>;
}
