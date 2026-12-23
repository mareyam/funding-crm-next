'use client';
import Link from 'next/link';
import { Fragment, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useCrm } from '@/lib/crm/store';
import { useSession } from '@/components/auth/SessionProvider';
import { canMoney, canPermissions, canSettings, roleName } from '@/lib/crm/access';
import { SignOutButton } from '@/components/auth/SignOutButton';

// Phone menu: the original MOB list (same order and short labels), active item scrolled into the middle.
const MOB: [string, string][] = [
  ['home', 'Home'], ['intake', 'Intake'], ['leads', 'Leads'], ['deals', 'Deals'], ['fit', 'Lender fit'], ['lenders', 'Lenders'],
  ['documents', 'Documents'], ['submissions', 'Submissions'], ['offers', 'Offers'], ['rules', 'Rules'], ['tasks', 'Tasks'],
  ['contacts', 'Contacts'], ['calendar', 'Calendar'], ['dialer', 'Dialer'], ['marketing', 'Marketing'], ['social-media', 'Social media'], ['commissions', 'Commissions'],
  ['reports', 'Reports'], ['workflows', 'Automations'], ['runs', 'Run log'], ['dlq', 'Dead letters'], ['setup', 'Setup guide'], ['settings', 'Settings'], ['permissions', 'Permissions'],
];

export function MobileNav() {
  const ses = useSession();
  const items = MOB.filter(([k]) => (k === 'commissions' ? canMoney(ses) : k === 'settings' || k === 'setup' ? canSettings(ses) : k === 'permissions' ? canPermissions(ses) : true));
  const pathname = usePathname();
  const cur = pathname === '/' ? 'home' : pathname.split('/')[1];
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const mn = ref.current, on = mn?.querySelector<HTMLElement>('.on');
    if (mn && on && mn.offsetParent) mn.scrollLeft = on.offsetLeft - mn.clientWidth / 2 + on.offsetWidth / 2;
  }, [cur]);
  return (
    <nav className="mobnav" id="mobnav" ref={ref}>
      {items.map(([h, l]) => (
        <Link key={h} href={h === 'home' ? '/' : '/' + h} className={cur === h ? 'on' : ''}>{l}</Link>
      ))}
    </nav>
  );
}

// Current user chip in the top bar.
// The signed-in person (from Supabase), with a small menu: email, role, change password, log out.
export function Me() {
  const s = useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  if (!s) return <div className="me" id="me" />;
  const ini = s.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" className="me" id="me" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        style={{ background: 'none', border: 0, cursor: 'pointer', font: 'inherit', color: 'inherit', padding: 0 }}>
        <span className="av" style={{ background: s.color }} title={s.name}>{ini}</span>
        <span>{s.name}</span>
      </button>
      {open ? (
        <div role="menu" className="card" style={{ position: 'absolute', right: 0, top: 'calc(100% + 8px)', width: 240, padding: 14, zIndex: 60, boxShadow: 'var(--shadow, 0 8px 24px rgba(0,0,0,.12))' }}>
          <div className="t1" style={{ fontWeight: 600 }}>{s.name}</div>
          <div className="t2" style={{ wordBreak: 'break-all' }}>{s.email}</div>
          <div className="t2" style={{ margin: '6px 0 12px' }}>{roleName(s.access)} · {s.workspace}</div>
          <div style={{ display: 'grid', gap: 8 }}>
            <Link className="btn sm" href="/update-password" style={{ justifyContent: 'center' }} onClick={() => setOpen(false)}>Change password</Link>
            <SignOutButton className="btn sm" style={{ justifyContent: 'center' }} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

// Copilot side panel (original copRender). The answers are the original's rule-based text, built from your
// records with every value escaped; links inside them use the original "#deal-..." form, which the engine routes.
function Copilot() {
  const crm = useCrm();
  const body = useRef<HTMLDivElement>(null);
  const cop = crm?.ui.cop();
  const n = cop?.hist.length ?? 0;
  useEffect(() => { if (body.current) body.current.scrollTop = body.current.scrollHeight; }, [n, cop?.open]);
  if (!crm || !cop) return <aside className="cop" id="cop" hidden aria-label="Copilot" />;
  const d = cop.deal;
  return (
    <aside className="cop" id="cop" hidden={!cop.open} aria-label="Copilot">
      <header>
        <div><h2>✦ Copilot</h2><div className="t2">{d ? d.business + ' · ' + d.id : 'Whole workspace'} · answers come from your CRM records</div></div>
        <button className="btn sm ghost" data-act="cop-close" aria-label="Close">✕</button>
      </header>
      <div className="cb" id="copb" ref={body}>
        {cop.hist.length ? cop.hist.map((h, i) => (
          <Fragment key={i}><div className="ask">{h.label}</div><div className="ans" dangerouslySetInnerHTML={{ __html: h.a }} /></Fragment>
        )) : <p className="mute">Ask about {d ? 'this deal' : 'your pipeline'} below.</p>}
      </div>
      <div className="qs">
        {cop.qs.map(([k, l]) => <button key={k} className="chip" data-act="cop-q" data-v={k}>{l}</button>)}
        {d ? null : <span className="t2">Open a deal to ask about it.</span>}
      </div>
    </aside>
  );
}

// Global overlays from the original page: modal, Copilot side panel, toast and the hidden file picker.
// The engine opens and fills these (forms, confirmations, Copilot), so React leaves their contents alone.
export function Overlays() {
  return (
    <>
      <div className="modal" id="modal" hidden suppressHydrationWarning>
        <div className="mbox" id="mbox" role="dialog" aria-modal="true" suppressHydrationWarning />
      </div>
      <Copilot />
      <div className="toast" id="toast" hidden suppressHydrationWarning />
      <input type="file" id="filepick" hidden />
    </>
  );
}
