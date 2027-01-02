'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { canEditAll, canWrite, isGlobal } from '@/lib/crm/access';
import Link from 'next/link';
import { UwCard, UwBadge } from '@/components/crm/UwCard';
import { pager, usePager } from '@/components/crm/Pager';
import { SentProof, SourceTag } from '@/components/crm/SourceTag';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AiReadBanner, AiFileLabel, AiProcessButton } from '@/components/crm/AiRead';
import { timelineState, useCrm, useWaiting, Waiting, type Crm } from '@/lib/crm/store';
import { ENTRIES, firstRowsShown, useQuickDeal } from '@/lib/crm/quick';
import { createClient } from '@/lib/supabase/client';
import { entryKey, sameEntry } from '@/lib/crm/timeline';
import { TimelineNote } from '@/components/crm/TimelineNote';
import { Av, DocBar, Loading, Options, PageHead, PaperBadge, StageBadge, TaskRow } from '@/components/crm/ui';
import { DealNotes } from '@/components/crm/DealNotes';
import { SourceTags } from '@/components/crm/SourceTags';
import { MatchTable } from '@/components/crm/MatchTable';
import { OfferRow } from '@/components/pages/OffersPage';
import { TAB_IC } from '@/components/crm/tabIcons';
import * as C from '@/lib/crm/calc';
import { useSession } from '@/components/auth/SessionProvider';
import { activityCodes } from '@/lib/crm/sync';

// Deal page (original dealView()). The open tab and the History filter belong to the original code, so its own
// jumps (to Offers after adding an offer, to Underwriting after Claude reads files) still work. Every button,
// select and form keeps the original action or form id, so saving behaves exactly as before.
// The page first shows the deal straight from the database (lib/crm/quick.ts). Until the old system is here, what it does
// (saving, pop-up forms) waits. Then the same page goes on with its data: same tab, same place, and typed text stays.
const SUB_ST = ['Submitted', 'In review', 'Approved', 'Declined'];

function nextAction(S: any, d: any): [string, string, string] {
  const c = d.contact.name, m = C.missing(S, d);
  switch (d.stage) {
    case 'NEW': return ['Call ' + c + ' and qualify the request.', 'Log the call', 'call'];
    case 'CON': return ['Send the application to ' + c + ' and get it signed.', 'Application received', 'app'];
    case 'APP': case 'DOC': return m.length ? [`Collect ${m.length} missing document${m.length > 1 ? 's' : ''} from ${c}.`, 'Open documents', 'tab:documents'] : ['File is complete. Match it to lenders.', 'Match lenders', 'tab:match'];
    case 'RDY': return ['Match lenders and submit the file.', 'Match lenders', 'tab:match'];
    case 'SUB': case 'REV': return ['Follow up with lenders that have not answered.', 'View submissions', 'tab:submissions'];
    case 'OFR': return ['Walk ' + c + ' through ' + d.offers.filter((o: any) => o.status === 'Pending').length + ' offers and get a decision.', 'Review offers', 'tab:offers'];
    case 'ACC': return ['Get the contract signed and confirm funding.', 'Mark funded', 'fund'];
    case 'FND': return !d.funding ? ['Marked funded without details. Record the funding.', 'Mark Funded', 'fund']
      : d.funding.renewalDate ? ['Funded. Renewal eligible on ' + C.fdate(Date.parse(d.funding.renewalDate + 'T12:00:00')) + ' (50% of the term). It moves to Renewals by itself.', 'View offers', 'tab:offers']
      : ['Funded. Check in for a renewal around ' + C.fdate(d.funding.date + 120 * C.DAY) + '.', 'Add renewal task', 'renewal'];
    case 'RNW': return ['Renewal eligible. Call ' + c + ' about a renewal, then use Mark Funded with type Renewal.', 'Mark Funded', 'fund'];
    default: return ['This deal is closed.', 'Reopen deal', 'reopen'];
  }
}

// Activity dates, in the viewer's own time zone like the other CRM dates.
const dayText = (t: number) => new Date(t).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
const whenText = (t: number) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
type ActAction = (action: 'pin' | 'unpin' | 'edit' | 'delete', a: any, text?: string) => Promise<boolean>;
const ActIcon = ({ d, fill }: { d: string; fill?: boolean }) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const PIN = 'M12 17v5M9 10.8a2 2 0 0 1-1.1 1.8l-1.8.9A2 2 0 0 0 5 15.2V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.8a2 2 0 0 0-1.1-1.7l-1.8-.9A2 2 0 0 1 15 10.8V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z';
const PENCIL = 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z';
const TRASH = 'M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6M10 11v6M14 11v6';
// Gmail notes are saved on separate lines: "Gmail: <subject>", what it says, then "Updated: <what changed>".
// Shown as separate parts with space between them; anything written another way is shown as it is.
const ActText = ({ text }: { text: string }) => {
  const lines = String(text || '').split('\n').map((x) => x.trim()).filter(Boolean);
  if (!/^Gmail: /.test(lines[0] || '') || lines.length < 2) return <>{text}</>;
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <div style={{ fontWeight: 600 }}>{lines[0].slice(7)}</div>
      {lines.slice(1).map((x, i) => (
        <div key={i} className={/^Updated: /.test(x) ? 't2' : undefined} style={{ fontWeight: 400 }}>{x.replace(/\s*\(Gmail\)$/, '')}</div>
      ))}
    </div>
  );
};
/** Emails of one conversation share their subject, whatever Re: / Fwd: is in front of it. */
const threadOf = (text: string) => {
  const s = String(text || '').split('\n')[0].trim();
  return /^Gmail: /.test(s) ? s.slice(7).replace(/^((re|fwd?|fw)\s*:\s*)+/i, '').trim().toLowerCase() : '';
};
/** Everything that happened to one activity, newest first. Rows pinned before the full list existed show their last pin only. */
function actHistory(crm: Crm, a: any): { at: number; what: string; before?: string }[] {
  const pins: any[] = Array.isArray(a.pin_log) ? a.pin_log : a.pinned_by && a.pinned_at ? [{ action: 'pin', name: a.pinned_by_name, at: a.pinned_at }] : a.pin_last ? [a.pin_last] : [];
  const edits: any[] = Array.isArray(a.edit_log) ? a.edit_log : [];
  return [
    ...pins.map((e) => ({ at: e.at, what: `${e.action === 'pin' ? 'Pinned' : 'Unpinned'} by ${e.name}` })),
    ...edits.map((e) => ({ at: e.at, what: `Edited by ${e.name}`, before: String(e.before || '') })),
  ].sort((x, y) => y.at - x.at).concat([{ at: a.t, what: a.by ? `Added by ${crm.h.user(a.by).name}` : a.gmail || /^Gmail: /.test(a.text || '') ? 'Added from Gmail' : 'Added' }]);
}
const ActRow = ({ crm, a, onAction, canEdit, canDelete, thread = [], more }: { crm: Crm; a: any; onAction?: ActAction; canEdit?: boolean; canDelete?: boolean; thread?: any[]; more?: boolean }) => {
  const pinned = !!a.pinned_by, wait = useWaiting();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hist, setHist] = useState(false);
  const others = thread.filter((x) => x !== a);
  const run = async (action: Parameters<ActAction>[0], text?: string) => {
    setBusy(true);
    const ok = await onAction!(action, a, text);
    setBusy(false);
    if (ok) setDraft(null);
  };
  const icon = (label: string, d: string, click: () => void, on = false) => (
    <button type="button" className="btn sm ghost" title={label} aria-label={label} aria-pressed={on || undefined} disabled={wait || busy} onClick={click}
      style={{ width: 28, height: 28, padding: 0, display: 'grid', placeItems: 'center', color: on ? 'var(--acc)' : 'var(--mute)' }}><ActIcon d={d} fill={on} /></button>
  );
  const toggle = (e: React.MouseEvent) => {
    if (draft !== null || (e.target as HTMLElement).closest('button, a, input, textarea') || window.getSelection()?.toString()) return;
    setHist(true);
  };
  return (
    <>
      <div onClick={toggle} style={{ cursor: draft === null ? 'pointer' : undefined, display: 'flex', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px 14px', padding: '16px 14px', lineHeight: 1.5, ...(pinned ? { background: 'var(--accsoft)', borderRadius: 10, borderBottom: 0, marginBottom: 12 } : {}) }}>
        <span className="ic" style={{ flexShrink: 0 }}>{(a.type || '?').slice(0, 2)}</span>
        <div style={{ flex: '1 1 200px', minWidth: 0 }}>
          {draft !== null ? (
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <textarea className="inp" aria-label="Edit activity" rows={2} style={{ flex: '1 1 200px', minWidth: 0 }} value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
              <button type="button" className="btn sm pri" disabled={busy || !draft.trim()} onClick={() => run('edit', draft)}>Save</button>
              <button type="button" className="btn sm" disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
            </div>
          ) : <div style={{ overflowWrap: 'anywhere', fontWeight: pinned ? 700 : undefined }}><ActText text={a.text} /></div>}
          <div className="t2" style={{ marginTop: 8 }}>
            {a.type}{a.by ? ' · ' + crm.h.user(a.by).name : ''} · {whenText(a.t)}
            {pinned ? <span style={{ color: 'var(--acc)' }}> · Pinned by {a.pinned_by_name}{a.pinned_at ? ' on ' + whenText(a.pinned_at) : ''}</span>
              : a.pin_last ? ` · Unpinned by ${a.pin_last.name} on ${whenText(a.pin_last.at)}` : ''}
            {' · '}<button type="button" onClick={() => setHist(true)} style={{ background: 'none', border: 0, padding: 0, font: 'inherit', color: 'var(--acc)', textDecoration: 'underline', cursor: 'pointer' }}>History</button>
          </div>
        </div>
        {onAction && draft === null ? (
          <div style={{ display: 'flex', gap: 6, flexShrink: 0, marginLeft: 'auto' }}>
            {icon(pinned ? 'Unpin' : 'Pin to top', PIN, () => run(pinned ? 'unpin' : 'pin'), pinned)}
            {canEdit ? icon('Edit', PENCIL, () => setDraft(a.text)) : null}
            {canDelete ? icon('Delete', TRASH, () => { if (confirm('Delete this activity? It will move to the Deleted section.')) run('delete'); }) : null}
          </div>
        ) : null}
      </div>
      {hist ? createPortal(
        <div onClick={() => setHist(false)} style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: '#1a1c20', color: '#e9ebee', borderRadius: 14, padding: '24px 28px', maxWidth: 600, width: '100%', maxHeight: '80vh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(0,0,0,.5)', lineHeight: 1.6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>Activity history</h3>
              <button type="button" onClick={() => setHist(false)} style={{ background: 'none', border: 0, fontSize: 20, cursor: 'pointer', color: '#9aa3ad', padding: '0 4px', lineHeight: 1 }}>✕</button>
            </div>
            <div style={{ padding: '12px 14px', background: '#252830', borderRadius: 10, marginBottom: 20, overflowWrap: 'anywhere' }}>
              <ActText text={a.text} />
              <div className="t2" style={{ marginTop: 6 }}>{a.type}{a.by ? ' · ' + crm.h.user(a.by).name : ''} · {whenText(a.t)}</div>
            </div>
            <div style={{ display: 'grid', gap: 16, overflowWrap: 'anywhere' }}>
              <div>
                <b style={{ fontSize: 13 }}>Timeline</b>
                <ul className="t2" style={{ margin: '8px 0 0', paddingLeft: 16, display: 'grid', gap: 6 }}>
                  {actHistory(crm, a).map((e, i) => <li key={i}>{whenText(e.at)} · {e.what}{e.before ? <div style={{ whiteSpace: 'pre-line', marginTop: 4 }}>Before: {e.before}</div> : null}</li>)}
                </ul>
              </div>
              {more && threadOf(a.text) ? <div className="t2">Other emails in this conversation: Loading…</div> : others.length ? (
                <div>
                  <b style={{ fontSize: 13 }}>Other emails in this conversation ({others.length})</b>
                  <ul style={{ margin: '8px 0 0', paddingLeft: 16, display: 'grid', gap: 10, maxHeight: 320, overflowY: 'auto', fontSize: 13 }}>
                    {others.map((x: any, i: number) => <li key={x.dbId || i}><div className="t2">{whenText(x.t)}</div>{String(x.text).split('\n').slice(1).join(' ').replace(/\s*\(Gmail\)/, '')}</li>)}
                  </ul>
                </div>
              ) : null}
            </div>
          </div>
        </div>,
        document.body
      ) : null}
    </>
  );
};
// Original form helpers F / FS: a label around an uncontrolled input or select.
const F = ({ name, label, val, extra }: { name: string; label: string; val: any; extra?: Record<string, string> }) => (
  <label className=""><>{label}</><input name={name} type="number" defaultValue={val ?? ''} {...extra} /></label>
);
const TabBtn = ({ k, cur, l, c }: { k: string; cur: string; l: string; c?: number | '' }) => (
  <button className={cur === k ? 'on' : ''} data-act="tab" data-v={k}>{TAB_IC[k]}{l}{c !== undefined && c !== '' ? <span className="c">{c}</span> : null}</button>
);

// A list that follows the newest value. While someone has it open it is left alone, and catches up when they are done.
function LiveSelect({ value, children, ...p }: { value: string; children: React.ReactNode } & Omit<React.ComponentProps<'select'>, 'value' | 'children'>) {
  const el = useRef<HTMLSelectElement>(null), open = useRef(false), shown = useRef(value);
  const follow = () => {
    const s = el.current;
    if (!s || open.current || shown.current === value) return;
    shown.current = value;
    if (s.value !== value) { s.value = value; if (s.selectedIndex < 0) s.selectedIndex = 0; }
  };
  useLayoutEffect(follow);
  return <select ref={el} {...p} defaultValue={value} onPointerDown={() => { open.current = true; }} onKeyDown={() => { open.current = true; }} onChange={() => { open.current = false; }} onBlur={() => { open.current = false; follow(); }}>{children}</select>;
}

// The Underwriting form shows the newest numbers, but never changes while someone is in it or has typed something that is not
// saved yet. `data-was` is what it showed when it was drawn: saving applies only the boxes that differ from it.
const UW = ['revenue', 'adb', 'deposits', 'nsf', 'fico', 'tib', 'positions'];
function UwForm({ d }: { d: any }) {
  const now = JSON.stringify(d.fin), [shown, setShown] = useState(now), f = JSON.parse(shown);
  const was: Record<string, string> = { ...Object.fromEntries(UW.map((k) => [k, String(f[k] ?? '')])), confirmed: f.confirmed ? '1' : '0' };
  const form = useRef<HTMLFormElement>(null), sent = useRef(false), wait = useWaiting();
  const follow = (inside: boolean) => {
    const el = form.current;
    if (now !== shown && el && (sent.current || (!inside && [...new FormData(el)].every(([k, v]) => v === was[k])))) setShown(now);
    sent.current = false;
  };
  useLayoutEffect(() => { follow(!!form.current?.contains(document.activeElement)); });
  return (
    <form id="uwform" key={shown} ref={form} className="fg" data-id={d.id} data-was={JSON.stringify(was)} onSubmitCapture={() => { sent.current = true; }} onBlur={(e) => { if (!form.current?.contains(e.relatedTarget as Node | null)) follow(false); }}>
      <F name="revenue" label="Monthly revenue ($)" val={f.revenue} extra={{ min: '0' }} />
      <F name="adb" label="Average daily balance ($)" val={f.adb} extra={{ min: '0' }} />
      <F name="deposits" label="Deposits per month" val={f.deposits} extra={{ min: '0' }} />
      <F name="nsf" label="NSF / negative days" val={f.nsf} extra={{ min: '0' }} />
      <F name="fico" label="FICO score" val={f.fico} extra={{ min: '300', max: '850' }} />
      <F name="tib" label="Time in business (months)" val={f.tib} extra={{ min: '0' }} />
      <F name="positions" label="Open positions" val={f.positions} extra={{ min: '0' }} />
      <label className="">Source<select name="confirmed" defaultValue={was.confirmed}><Options items={[['0', 'From application'], ['1', 'Confirmed from bank statements']]} /></select></label>
      <div style={{ gridColumn: '1/-1' }}><button className="btn pri" disabled={wait}>Save underwriting</button></div>
    </form>
  );
}

// What getting the newest copy of this deal came to, when there is something to say about it.
const CHECKED: Record<string, string> = { failed: 'Could not check for newer changes', deleted: 'This deal was deleted by someone else.', away: 'This deal was deleted, or you no longer have access to it.' };

export function DealPage({ id }: { id: string }) {
  const old = useCrm();   // the old system, once it is here
  const session = useSession();
  const [direct] = useState(!old);   // opened before the old system was ready: read straight from the database
  const ctx = useMemo(() => (direct && session && session.memberId !== 'dev-no-auth' ? { sb: createClient(), ws: session.workspaceId, myMemberId: session.memberId, role: session.role, access: session.access } : null), [direct, session]);
  const fast = useQuickDeal(ctx, id), q = fast.q, wait = !old, crm = old ?? fast.crm;
  useEffect(() => { if (q || fast.gone || fast.failed) firstRowsShown(); }, [q, fast.gone, fast.failed]);   // the old system starts after the deal is on screen
  const [look, setLook] = useState<{ id: string; tab?: string; hist?: string } | null>(null), seen = look?.id === id ? look : null;   // the tab and filter, until the old system keeps them
  useEffect(() => { if (old) setLook(null); }, [old]);
  const [taken, setTaken] = useState(false);
  const pgH = usePager(), pgA = usePager();
  const [actFrom, setActFrom] = useState(''), [actTo, setActTo] = useState('');
  const owner = isGlobal(session); // only a Global Admin may edit a funding by hand or delete (the database checks it too)
  // Same tab title as the original: the business name.
  const title = crm ? (crm.h.deal(id)?.business || 'Deal') + ' · ' + crm.S.settings.company : '';
  useEffect(() => {
    if (!title) return;
    // Next.js writes the layout's default title after navigation; put the business name back whenever that happens.
    const apply = () => { if (document.title !== title) document.title = title; };
    apply();
    const mo = new MutationObserver(apply);
    mo.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => mo.disconnect();
  }, [title]);
  // The newest copy of this deal: when the page opens, and when someone comes back to this tab. No timer, no reload.
  const ready = !!old, [checked, setChecked] = useState('');
  useEffect(() => {
    if (!ready) return;
    let here = true;
    const check = async () => { const r = await window.__CRM_BOOT?.refresh?.('deals', id); if (here) setChecked(r ? r.state : ''); };
    const back = () => { if (document.visibilityState === 'visible') check(); };
    check();
    document.addEventListener('visibilitychange', back);
    return () => { here = false; document.removeEventListener('visibilitychange', back); setChecked(''); };
  }, [ready, id]);
  if (!crm && !fast.gone) return <Loading />;
  const d = crm?.h.deal(id);   // also finds a new deal by the number it had before its first save
  if (!crm || !d) {
    return (
      <main className="view">
        <PageHead crumb={<Link href="/deals">Deals</Link>} title="Deal not found" sub={`There is no deal ${id}.`} actions={<Link className="btn" href="/deals">Back to deals</Link>} />
      </main>
    );
  }
  const S = crm.S as any, h = crm.h;
  old?.ui.openDeal(id, seen?.tab, seen?.hist);
  const tab = old ? old.ui.getDealTab() : seen?.tab || 'overview';
  const some = wait && !q;   // only what the Deals list showed is here
  const done = !!old && timelineState() === 'ready';   // until then d.act holds only what was added on this page, and the entries read straight from the database stay
  const act: any[] = done || wait || !q ? d.act : [...d.act, ...q.d.act.filter((a: any) => !d.act.some((x: any) => x.t === a.t && x.text === a.text))].sort((a: any, b: any) => (b.t || 0) - (a.t || 0));
  const tlReady = done || !!q, whole = done || (!!q && q.read >= q.total);   // whole: not only the newest entries
  const inReach = (a: any) => whole || !q || (a.t || 0) >= q.edge, later = whole || !q ? 0 : q.total - q.d.act.length;
  const note = !tlReady ? <TimelineNote wait={wait} /> : timelineState() === 'error' ? <TimelineNote /> : null;
  if (done && q && !taken) {   // the old system's own entries take over: what is open stays open, and the same number stays on screen
    setTaken(true);
    for (const a of d.act) { const was = a.dbId && q.d.act.find((x: any) => x.dbId === a.dbId); if (was) sameEntry(a, was); }
    if (q.read > ENTRIES) for (const pg of [pgH, pgA]) pg.set({ p: 0, size: q.read <= 100 ? 100 : 0, n: -1 });
  }
  const moreBar = (
    <div className="row pgbar" style={{ gap: 8, alignItems: 'center', justifyContent: 'flex-end', padding: '10px 4px', flexWrap: 'wrap' }}>
      <span className="mute" style={{ marginRight: 'auto' }}>{fast.more === 'failed' ? 'Could not load more. Please try again.' : `Newest ${q?.read} of ${q?.total}`}</span>
      <button type="button" className="btn sm" disabled={fast.more === 'loading'} onClick={fast.loadMore}>{fast.more === 'loading' ? 'Loading…' : 'Load more'}</button>
    </div>
  );
  // the tabs, and links to other pages, work before the old system is here
  const onClick = !wait ? undefined : (e: React.MouseEvent) => {
    const t = e.target as HTMLElement, b = t.closest<HTMLElement>('[data-act]'), v = b?.dataset.v || '', href = t.closest('a[href^="#"]')?.getAttribute('href');
    if (b?.dataset.act === 'tab' || (b?.dataset.act === 'next' && v.startsWith('tab:'))) { setLook({ id, ...seen, tab: v.replace('tab:', '') }); window.scrollTo(0, 0); }
    else if (b?.dataset.act === 'hist-f') setLook({ id, ...seen, hist: v });
    else if (href) { e.preventDefault(); window.__crmNav?.('/' + encodeURIComponent(href.slice(1))); }
  };
  const loading = <p className="mute" role="status" style={{ margin: 0 }}>Loading…</p>;
  const s = C.stage(S, d.stage), f = d.fin, m = C.missing(S, d);
  const track = S.stages.filter((x: any) => x.type !== 'lost' || ['ONA', 'NAP', 'KIF'].includes(x.id) || x.id === d.stage), ci = C.sIdx(S, d.stage);
  const convo = (S.convos || []).find((c: any) => c.deal === d.id);
  const tabs: [string, string, (number | '')?][] = [['overview', 'Overview'], ['underwriting', 'Underwriting'], ['documents', 'Documents', m.length || ''], ['match', 'Lender match'],
    ['submissions', 'Submissions', d.subs.length || ''], ['offers', 'Offers & funding', d.offers.length || ''], ['exchange', 'Exchange', convo?.msgs.length || ''], ['activity', 'Activity', tlReady ? act.filter((a: any) => !a.deleted).length + later : ''], ['history', 'History']];
  const lname = (lid: string) => (S.lenders.find((l: any) => l.id === lid) || { name: 'Unknown lender' }).name;

  const actAction: ActAction = async (action, a, text) => {
    try {
      const key = a.dbId ? { id: a.dbId } : { code: activityCodes(d)[d.act.indexOf(a)] };
      const r = await fetch('/api/deals/activity', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action, ...key, text }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { alert(j.error || 'Could not save. Please try again.'); return false; }
      a.dbId = j.id;
      if (action === 'delete') Object.assign(a, j.patch);
      else if (action === 'edit') Object.assign(a, { text: j.text }, j.patch);
      else { delete a.pinned_by; delete a.pinned_by_name; delete a.pinned_at; Object.assign(a, j.patch); }
      crm.render();
      return true;
    } catch { alert('Network error. Please try again.'); return false; }
  };

  let body: React.ReactNode = null;
  if (tab === 'overview') {
    const [na, nb, nact] = nextAction(S, d);
    const ts = S.tasks.filter((t: any) => t.deal === d.id && !t.done);
    const ps = C.preScreen(S, d), pp = C.paper(d);
    const fin: [any, string][] = [[C.money(f.revenue), 'Monthly revenue'], [C.money(f.adb), 'Avg. daily balance'], [f.deposits, 'Deposits / mo'], [f.nsf, 'NSF / negative days'], [f.fico, 'FICO (est.)'],
      [Math.floor(f.tib / 12) + ' yr ' + (f.tib % 12) + ' mo', 'Time in business'], [f.positions, 'Open positions'], [C.money(f.revenue * 12), 'Annual revenue']];
    body = (
      <>
        {d.ai?.uw && d.ai.uw.decision !== 'pending' ? (
          <div className="alert" style={{ border: '1px solid var(--line)' }}><div><b>Claude underwriting: </b><UwBadge d={d} />{d.ai.uw.amount ? <span className="t2"> · ask for ${Math.round(d.ai.uw.amount).toLocaleString('en-US')}</span> : null}{d.ai.uw.basis ? <div style={{ color: 'var(--warn)' }}>⚠ {d.ai.uw.basis}</div> : null}{d.ai.uw.next ? <div className="t2">{d.ai.uw.next}</div> : null}</div><button className="btn sm" data-act="tab" data-v="underwriting">See underwriting</button></div>
        ) : null}
        {m.length && s.type === 'open' && ci >= 1 ? (
          <div className="alert warn"><div><b>Requires additional information</b><div className="t2">{m.length} document{m.length > 1 ? 's' : ''} outstanding</div></div><button className="btn sm" data-act="tab" data-v="documents">View checklist</button></div>
        ) : null}
        {C.fundsOf(d).length ? (
          <div className="card" style={{ borderLeft: '4px solid var(--good)', padding: '14px 16px' }}>
            <div className="hd" style={{ marginBottom: 8 }}>
              <h2 style={{ margin: 0 }}>Funding</h2>
              <span className="row" style={{ gap: 18, flexWrap: 'wrap' }}>
                <span><span className="mute">Funded </span><b style={{ fontSize: 17 }}>{C.money(C.fundedTotal(d))}</b></span>
                <span><span className="mute">Fundings </span><b style={{ fontSize: 17 }}>{C.fundsOf(d).length}</b></span>
                <span className="mny"><span className="mute">Commission </span><b style={{ fontSize: 17, color: 'var(--good)' }}>{C.money(C.commTotal(d))}</b></span>
              </span>
            </div>
            {(() => { const r = C.renewalOf(d); return (
              <div className="row" style={{ gap: 22, flexWrap: 'wrap', margin: '0 0 12px', padding: '10px 12px', background: 'var(--soft)', borderRadius: 10 }}>
                <span><span className="mute">Renewal date </span><b style={{ fontSize: 16 }}>{r ? C.fdate(r.date) : 'Not set'}</b></span>
                <span><span className="mute">Days remaining </span><b style={{ fontSize: 16, color: r && r.days <= 0 ? 'var(--good)' : r && r.days <= 30 ? '#f59e0b' : undefined }}>{!r ? '—' : r.days > 0 ? r.days + ' days' : r.days === 0 ? 'Today' : `Eligible now (${-r.days} days ago)`}</b></span>
                <span><span className="mute">Funder </span><b style={{ fontSize: 16 }}>{r ? (lname(r.lender) === 'Unknown lender' && r.lender ? r.lender : lname(r.lender)) : '—'}</b></span>
              </div>
            ); })()}
            <div className="tw">
              <table className="stack" style={{ width: '100%', fontSize: 14 }}>
                <thead><tr>
                  <th>Funder / lender</th><th className="num">Amount</th><th className="num mny">Points</th><th className="num mny">Commission</th><th className="num mny">PSF</th><th>Funded</th>
                  <th>Term</th><th>Type</th><th>Renewal eligible</th><th>Rep</th><th className="mny">Commission</th><th>Recorded</th>{owner ? <th></th> : null}
                </tr></thead>
                <tbody>
                  {C.fundsOf(d).map((f: any) => (
                    <tr key={f.id || f.date}>
                      <td><b>{lname(f.lender) === 'Unknown lender' && f.lender ? f.lender : lname(f.lender)}</b><div className="t2">{f.id || d.id}</div></td>
                      <td className="num"><b>{C.money(f.amount)}</b></td>
                      <td className="num mny">{f.points}%</td>
                      <td className="num mny">{C.money(f.commission)}</td>
                      <td className="num mny">{f.psf === null || f.psf === undefined ? '—' : C.money(f.psf)}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{C.fdate(f.date)}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{f.termCount ? `${f.termCount} ${f.termUnit || 'days'}` : '—'}{f.freq ? <div className="t2">paid {f.freq}</div> : null}</td>
                      <td><span className="badge">{f.type === 'renewal' ? 'Renewal' : 'New deal'}</span></td>
                      <td style={{ whiteSpace: 'nowrap' }}>{f.renewalDate ? C.fdate(Date.parse(f.renewalDate + 'T12:00:00')) : '—'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}><b>{f.rep ? crm.h.user(f.rep).name : f.repName || '—'}</b></td>
                      <td className="mny"><span className={'badge ' + (f.paid ? 'b-good' : '')}>{f.paid ? 'Paid' : 'Not paid yet'}</span></td>
                      <td className="t2" style={{ whiteSpace: 'nowrap' }}>{f.source === 'sheet' ? 'Funding Book' : f.markedBy ? <>{crm.h.user(f.markedBy).name}{f.markedAt ? <div>{C.fdate(f.markedAt)}</div> : null}</> : '—'}</td>
                      {owner ? <td><button className="btn sm" data-act="edit-fund" disabled={wait} data-id={d.id} data-f={f.id || d.id}>Edit</button></td> : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
        <div className="split">
          <div className="grid">
            <div className="card"><div className="hd"><h2>Details{wait ? <small className="t2" role="status" style={{ fontWeight: 400 }}> · Client history: Loading…</small> : null}</h2><button className="btn sm" data-act="edit-deal" disabled={wait} data-id={d.id}>Edit</button></div>
              <dl className="kv">
                <dt>Business</dt><dd>{d.business}</dd><dt>Industry</dt><dd>{d.industry}</dd><dt>Location</dt><dd>{d.city}, {d.state}</dd>
                <dt>Requested funding</dt><dd>{C.amountText(d)} · {d.product}</dd><dt>Use of funds</dt><dd>{d.use || '—'}</dd>
                <dt>Contact</dt><dd>{d.contact.name}{d.contact.title ? ', ' + d.contact.title : ''}<div className="t2">{d.contact.phone} · {d.contact.email}</div></dd>
                <dt>Source</dt><dd>{d.source}</dd>
                <dt>Submitted</dt><dd>{C.fdate(C.dealDate(d))} <span className="t2">({C.monthLabel(C.monthKey(C.dealDate(d)))})</span></dd>
                {Object.keys((d as any).stageDates || {}).length ? <><dt>Stage dates</dt><dd>{Object.entries((d as any).stageDates as Record<string, string>).sort((a, b) => Date.parse(a[1]) - Date.parse(b[1]))
                  .map(([k, v]) => `${C.stage(S, k).name} ${C.fdate(Date.parse(v))}`).join(' → ')}</dd></> : null}
              </dl>
              {C.clientDeals(S, d).length ? <div style={{ marginTop: 10 }}><b>Client history</b>
                {C.clientDeals(S, d).sort((a, b) => C.dealDate(a) - C.dealDate(b)).map((x) => (
                  <div key={x.id} className="t2"><a href={`/deals/${encodeURIComponent(x.id)}`}>{x.id}</a> · {C.fdate(C.dealDate(x))} · {C.stage(S, x.stage).name}{x.funding ? ' · funded ' + C.money(x.funding.amount) : ''}</div>))}
              </div> : null}
            </div>
            <div className="card"><div className="hd"><h2>Financial profile</h2><button className="btn sm" data-act="tab" data-v="underwriting">{f.confirmed ? 'Edit' : 'Confirm underwriting data'}</button></div>
              <div className="fin">{fin.map(([a, b]) => <div key={b}><b>{a}</b><small>{b}</small></div>)}</div>
              <p className="note">{f.confirmed ? 'Confirmed from bank statements.' : 'From the application. Not confirmed yet.'}{(d as any).ai?.at ? <b style={{ color: '#22c55e', marginLeft: 8 }}>✓ Processed by AI on {C.fdate((d as any).ai.at)}</b> : null}</p>
            </div>
            {(d as any).sheetNotes ? <div className="card"><div className="hd"><h2>From the sheet</h2></div>
              <div style={{ whiteSpace: 'pre-wrap', fontSize: 13, lineHeight: 1.45 }}>{String((d as any).sheetNotes)}</div>
              <p className="note">STATUS and FUNDED columns of the submission sheet. Updated on every sheet sync.</p>
            </div> : null}
            <div className="card"><div className="hd"><h2>Recent activity</h2><button className="btn sm" data-act="tab" data-v="activity">All activity</button></div>
              <div className="tl">{act.filter((a: any) => !a.deleted && inReach(a)).slice(0, 4).map((a: any) => <ActRow key={entryKey(a)} crm={crm} a={a} />)}</div>
              {note}
            </div>
          </div>
          <div className="grid">
            <div className="card"><h2 style={{ marginBottom: 12 }}>At a glance</h2>
              <dl className="kv" style={{ gridTemplateColumns: '110px minmax(0,1fr)' }}>
                <dt>Stage</dt><dd><StageBadge crm={crm} id={d.stage} /></dd>
                <dt>Owner</dt><dd><LiveSelect value={d.owner} className="inp" data-act="owner" disabled={wait} data-id={d.id} aria-label="Owner"><Options items={S.team.map((u: any) => [u.id, u.name])} /></LiveSelect></dd>
                <dt>Amount</dt><dd>{C.amountText(d)}</dd><dt>Product</dt><dd>{d.product}</dd>
                <dt>Paper</dt><dd><PaperBadge crm={crm} d={d} /><div className="t2" style={{ marginTop: 3 }}>{pp.why}</div></dd>
                <dt className="mny">Commission</dt><dd className="mny">{C.money(C.estComm(S, d))} <span className="t2">{d.funding ? 'earned' : 'estimated'}</span></dd>
                <dt>Win chance</dt><dd>{Math.round(s.prob * 100)}%</dd>
              </dl>
            </div>
            <div className="card"><div className="hd"><h2>Pre-screen</h2><Link className="btn sm ghost" href="/rules">Rules</Link></div>
              {some ? loading : <span className={'badge ' + ps.cls}>{ps.verdict}</span>}
              {ps.hits.map((r: any) => <div key={r.id} className="t2" style={{ marginTop: 6 }}>• {r.name} <span className="mute">→ {r.then}</span></div>)}
            </div>
            <div className="card" style={{ borderColor: 'var(--acc)' }}><h2 style={{ marginBottom: 6 }}>Next best action</h2><p style={{ margin: '0 0 12px' }}>{na}</p><button className="btn pri" data-act="next" disabled={wait && !nact.startsWith('tab:')} data-id={d.id} data-v={nact}>{nb}</button></div>
            <div className="card"><div className="hd"><h2>Tasks</h2><button className="btn sm" data-act="new-task" disabled={wait} data-deal={d.id}>+ Add</button></div>
              <div className="list">{some ? loading : ts.length ? ts.map((t: any) => <TaskRow key={t.id} crm={crm} t={t} />) : <p className="mute" style={{ margin: 0 }}>No open tasks.</p>}</div>
            </div>
            <DealNotes deal={d.id} />
          </div>
        </div>
      </>
    );
  }

  if (tab === 'underwriting') {
    const flags = ([[f.nsf > 3, f.nsf + ' NSF / negative days is above the usual limit of 3'], [f.fico < 580, 'FICO under 580 limits you to high-risk lenders'], [f.tib < 12, 'Under 1 year in business'],
      [f.positions >= 2, f.positions + ' existing positions, many lenders stop at 2'], [f.adb < f.revenue * 0.1, 'Average daily balance is under 10% of monthly revenue'],
      [d.product === 'MCA' && d.amount > f.revenue * 1.5, 'Request is more than 1.5× monthly revenue']] as [boolean, string][]).filter((x) => x[0]);
    body = (
      <div className="split">
        <div className="card"><h2 style={{ marginBottom: 12 }}>Underwriting data</h2>
          <UwForm key={d.id} d={d} />
        </div>
        <div className="grid">
          {some ? <div className="card"><h2 style={{ marginBottom: 6 }}>✦ Claude underwriting</h2>{loading}</div> : <UwCard d={d} />}
          <div className="card"><h2 style={{ marginBottom: 8 }}>Quick read</h2>
            <dl className="kv" style={{ gridTemplateColumns: '140px minmax(0,1fr)' }}>
              <dt>Annual revenue</dt><dd>{C.money(f.revenue * 12)}</dd><dt>Suggested MCA</dt><dd>{C.money(f.revenue * 0.8)} to {C.money(f.revenue * 1.25)}</dd><dt>Daily deposits</dt><dd>{C.money(f.revenue / 21)}</dd>
            </dl>
          </div>
          <div className="card"><h2 style={{ marginBottom: 8 }}>Risk flags</h2>
            {flags.length ? flags.map((x, i) => <div key={i} className="chk n" style={{ display: 'flex', marginBottom: 6 }}>⚠ {x[1]}</div>) : <div className="chk y">✓ No red flags</div>}
          </div>
        </div>
      </div>
    );
  }

  if (tab === 'documents') {
    body = (
      <div className="card">
        {d.docCheck ? (
          <div className={'alert ' + (d.docCheck.complete ? 'ok' : 'warn')} style={{ marginBottom: 12 }}>
            <div><b>{d.docCheck.complete ? '✓ All application documents received' : 'Missing: ' + d.docCheck.missing.join('; ')}</b>
              <div className="t2">Bank statements {d.docCheck.statements} of 3 · Signed application {d.docCheck.signedApp ? '✓' : '✗'} · Checked {C.fdate(Date.parse(d.docCheck.at))} from the email “{d.docCheck.lastEmail?.subject || ''}”{d.docCheck.alertedAt ? ` · Slack alert sent ${C.fdate(Date.parse(d.docCheck.alertedAt))}` : ''}</div></div>
          </div>
        ) : null}
        <div className="hd"><h2>Document checklist for {d.product}</h2>
          <span className="row"><DocBar crm={crm} d={d} /><AiProcessButton d={d} /><a className="btn sm" href={`#up-${d.id}`}>Merchant upload page</a><button className="btn sm" data-act="up-copy" disabled={wait} data-id={d.id}>Copy upload link</button></span>
        </div>
        <div className="list">{C.need(S, d).map((k: string) => (
          <div key={k} style={{ alignItems: 'center' }}>
            <button className={'check' + (d.docs[k] ? ' on' : '')} data-act="doc" disabled={wait} data-id={d.id} data-k={k} aria-label="Received">{d.docs[k] ? '✓' : ''}</button>
            <div style={{ flex: 1 }}><div className="t1">{/^bs\d+$/.test(k) ? C.bsLabel(d, k) : crm.c.DOCS[k]}</div><div className="t2">{d.files[k] ? 'File: ' + d.files[k] + ((d.blobs || {})[k] ? ' · stored' : ' · name only') : d.docs[k] ? 'Received' : 'Not received'}</div>
              {some && d.blobs?.[k] ? loading : <AiFileLabel d={d} k={k} />}</div>
            <span className="row" style={{ flexWrap: 'nowrap' }}>
              {d.files[k] ? <button className="btn sm pri" data-act="doc-view" disabled={wait} data-id={d.id} data-k={k}>View</button> : null}
              <button className="btn sm" data-act="attach" disabled={wait} data-id={d.id} data-k={k}>{d.files[k] ? 'Replace file' : 'Attach file'}</button>
              {d.files[k] ? <button className="btn sm danger" data-act="doc-del" disabled={wait} data-id={d.id} data-k={k}>Delete</button> : null}
            </span>
          </div>
        ))}</div>
        <div style={{ margin: '12px 0' }}><button className="btn sm" data-act="add-statement" disabled={wait} data-id={d.id}>+ Add Statement</button></div>
        <p className="note">Attached files are stored privately with your CRM, so you can open them with <b>View</b>. Files attached before Dec 11 only saved their name: attach them again to store them. <b>✦ Process with AI</b> reads bank statements and the application and fills in the Underwriting tab for you to check.</p>
      </div>
    );
  }

  if (tab === 'match') body = some ? loading : <MatchTable crm={crm} d={d} />;

  if (tab === 'submissions') {
    body = (
      <div className="tw"><table className="stack">
        <thead><tr><th>Lender</th><th>Sent</th><th>Status</th><th>Note</th><th></th></tr></thead>
        <tbody>{d.subs.length ? d.subs.map((x: any) => (
          <tr key={x.id}>
            <td className="t1">{lname(x.lender)}</td><td className="t2">{C.fdate(x.date)}</td>
            <td><LiveSelect value={x.status} className="inp" data-act="sub-status" disabled={wait} data-id={d.id} data-s={x.id} aria-label="Status"><Options items={SUB_ST} /></LiveSelect>{some ? null : <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}><SourceTag s={x} /><SentProof s={x} /></div>}</td>
            <td className="t2">{some ? 'Loading…' : x.note}</td>
            <td><a className="btn sm" href={`#lend-${d.id}-${x.id}`}>Lender page</a> {x.status === 'Approved' ? <button className="btn sm pri" data-act="new-offer" disabled={wait} data-id={d.id} data-l={x.lender}>Add offer</button> : null}</td>
          </tr>
        )) : <tr><td colSpan={5} className="empty">Not submitted yet. <button className="btn sm" data-act="tab" data-v="match">Match lenders</button></td></tr>}</tbody>
      </table></div>
    );
  }

  if (tab === 'offers') {
    body = (
      <>
        <div className="row" style={{ marginBottom: 12 }}><span className="mute">{d.offers.length} offers</span><button className="btn pri" style={{ marginLeft: 'auto' }} data-act="new-offer" disabled={wait} data-id={d.id}>+ Add offer</button></div>
        <div className="tw"><table className="stack">
          <thead><tr><th>Lender</th><th className="num">Amount</th><th className="num">Factor</th><th className="num">Payback</th><th>Term</th><th className="num">Payment</th><th className="num mny">Commission</th><th>Status</th><th></th></tr></thead>
          <tbody>{d.offers.length ? d.offers.map((o: any) => <OfferRow key={o.id} crm={crm} d={d} o={o} />) : <tr><td colSpan={9} className="empty">No offers yet.</td></tr>}</tbody>
        </table></div>
      </>
    );
  }

  if (tab === 'exchange') {
    const em = S.intake.filter((i: any) => i.deal === d.id);
    const items = [...(convo ? convo.msgs : []), ...em.map((i: any) => ({ t: i.received, dir: 'in', ch: 'Email', text: i.subject + ' · ' + i.files.join(', ') }))].sort((a: any, b: any) => a.t - b.t);
    const shared = C.need(S, d).filter((k: string) => d.docs[k]);
    body = some ? loading : (
      <div className="split">
        <div className="card">
          <div className="hd"><h2>Conversation with {d.contact.name}</h2><span className="t2">{d.contact.phone}</span></div>
          <div className="thread">{items.length ? items.map((x: any, i: number) => (
            <div key={i} className={'msg ' + (x.dir === 'out' ? 'out' : '')}>{x.text}<small>{x.ch || 'SMS'} · {h.ago(x.t)}{x.dir === 'out' ? ' · saved here' : ''}</small></div>
          )) : <p className="mute">No messages yet.</p>}</div>
          <form id="exform" data-id={d.id} className="row" style={{ marginTop: 12 }}>
            <select name="ch" className="inp" aria-label="Channel" defaultValue="SMS"><Options items={['SMS', 'Email']} /></select>
            <input name="text" className="inp" style={{ flex: 1, minWidth: 180 }} placeholder="Write a message" required aria-label="Message" />
            <button className="btn pri" disabled={wait}>Send</button>
          </form>
          <p className="note">Messages are saved to this conversation. Delivery needs a phone and SMS provider wired up to this CRM.</p>
        </div>
        <div className="grid">
          <div className="card"><h2 style={{ marginBottom: 8 }}>Shared files</h2>
            {shared.length ? shared.map((k: string) => <div key={k} className="t2" style={{ padding: '3px 0' }}>✓ {/^bs\d+$/.test(k) ? C.bsLabel(d, k) : crm.c.DOCS[k]}{d.files[k] ? ' · ' + d.files[k] : ''}</div>) : <p className="mute">None yet.</p>}
          </div>
          <div className="card"><h2 style={{ marginBottom: 8 }}>Need words?</h2><button className="btn" data-act="cop-draft" disabled={wait} data-id={d.id}>✦ Draft a follow-up</button></div>
        </div>
      </div>
    );
  }

  if (tab === 'history') {
    const histF = old ? old.ui.getHistF() : seen?.hist || 'all';
    const liveAct = act.filter((a: any) => !a.deleted && inReach(a));
    const st = liveAct.filter((a: any) => a.type === 'Stage').slice().reverse(), marks: { t: number; name: string }[] = [{ t: d.created, name: 'Created' }];
    st.forEach((a: any) => { const mm = a.text.match(/ to (.+?)(?: \(|$)/); marks.push({ t: a.t, name: mm ? mm[1] : a.text }); });
    if (marks.length === 1) marks.push({ t: Math.max(C.lastTouch(d), act[0]?.t || 0), name: s.name + ' (current)' });
    const src = (a: any) => (/import|submission page/i.test(a.text) ? 'imports' : a.by ? 'people' : 'auto');
    const all = liveAct.filter((a: any) => a.type !== 'Call' && a.type !== 'Note'), ch = all.filter((a: any) => histF === 'all' || src(a) === histF);
    const cnt = (k: string) => all.filter((a: any) => src(a) === k).length;
    const blank = (v: any) => (v === '' || v == null ? 'blank' : String(v));
    body = (
      <div className="split">
        <div className="tw">
          <div style={{ padding: '14px 16px 6px' }}><h2>History</h2><div className="t2" style={{ margin: '2px 0 10px' }}>Who changed what, and when, field by field</div>
            <div className="seg">{([['all', 'All changes', all.length], ['people', 'People', cnt('people')], ['auto', 'Automations', cnt('auto')], ['imports', 'Imports', cnt('imports')]] as [string, string, number][]).map(([k, l, n]) => (
              <button key={k} className={histF === k ? 'on' : ''} data-act="hist-f" data-v={k}>{l}{whole ? ` · ${n}` : ''}</button>
            ))}</div>
          </div>
          {!tlReady ? <div style={{ padding: '0 16px 16px' }}>{note}</div> : ch.length || !whole ? null : <p className="mute" style={{ padding: '0 16px 16px' }}>No changes recorded for this filter.</p>}
          <table className="stack">
            <thead><tr><th>When</th><th>Type</th><th>Change</th><th>By</th></tr></thead>
            <tbody>{(whole ? pager(pgH, ch).items : ch).map((a: any, i: number) => (
              <tr key={i}>
                <td className="t2" style={{ whiteSpace: 'nowrap' }}>{C.fdate(a.t)}<div>{new Date(a.t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</div></td>
                <td><span className="badge">{a.type}</span></td>
                <td>{a.diff ? <><div className="t1">{a.text}</div>{a.diff.map((x: any, j: number) => <div key={j} className="t2" style={{ marginTop: 2 }}><b>{x[0]}:</b> <s>{blank(x[1])}</s> → {blank(x[2])}</div>)}</> : a.text}</td>
                <td>{a.by ? <Av crm={crm} id={a.by} /> : <span className="t2">{src(a) === 'imports' ? 'Import' : 'Automation'}</span>}</td>
              </tr>
            ))}</tbody>
          </table>
          {whole ? pager(pgH, ch).bar : tlReady ? moreBar : null}
        </div>
        <div className="card"><h2 style={{ marginBottom: 10 }}>Time in each stage</h2>
          <div className="list">{!tlReady ? note : !whole ? loading : marks.map((mk, i) => {
            const end = marks[i + 1] ? marks[i + 1].t : Date.now(), days = (end - mk.t) / C.DAY;
            return <div key={i}><span className={'dot ' + (i === marks.length - 1 ? '' : 'g')} /><div style={{ flex: 1 }}><div className="t1">{mk.name}</div><div className="t2">{C.fdate(mk.t)}</div></div><span className="t2">{days < 1 ? Math.max(1, Math.round(days * 24)) + 'h' : Math.round(days) + 'd'}</span></div>;
          })}</div>
        </div>
      </div>
    );
  }

  if (tab === 'activity') {
    const canLog = canEditAll(session) || (canWrite(session) && (d.owner === session?.memberId || d.owner === S.settings.user));
    const active = act.filter((a: any) => !a.deleted);
    const deleted = act.filter((a: any) => a.deleted);
    const lo = actFrom ? new Date(actFrom + 'T00:00:00').getTime() : -Infinity, hi = actTo ? new Date(actTo + 'T23:59:59.999').getTime() : Infinity;
    const threads = new Map<string, any[]>();
    for (const x of [...active].sort((p: any, q: any) => (q.t || 0) - (p.t || 0))) { const k = threadOf(x.text); if (k) threads.set(k, [...(threads.get(k) || []), x]); }
    const shown = active.filter((a: any) => (a.pinned_by || inReach(a)) && (a.t || 0) >= lo && (a.t || 0) <= hi);
    const sorted = [...shown].sort((a: any, b: any) => {
      const ap = a.pinned_by ? 1 : 0, bp = b.pinned_by ? 1 : 0;
      if (ap !== bp) return bp - ap;
      if (ap && bp) return (b.pinned_at || 0) - (a.pinned_at || 0);
      return (b.t || 0) - (a.t || 0);
    });
    body = (
      <div style={{ display: 'flex', gap: 20, alignItems: 'flex-start' }}>
        <div className="card" style={{ flex: '1 1 0', minWidth: 0 }}>
          {canLog ? <form id="noteform" data-id={d.id} className="row" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
            <select name="type" className="inp" aria-label="Type" defaultValue="Note"><Options items={['Note', 'Call', 'Email', 'SMS', 'Meeting']} /></select>
            <input name="text" className="inp" style={{ flex: 1, minWidth: 200 }} placeholder="What happened?" aria-label="Activity" required />
            <button className="btn pri" disabled={wait}>Log</button>
          </form> : <p className="mut" style={{ margin: '0 0 10px' }}>Only {crm.h.user(d.owner)?.name || 'the deal owner'} (deal owner) or a role that edits all deals can log activity on this deal.</p>}
          <div className="row" style={{ gap: 12, flexWrap: 'wrap', margin: '14px 0 24px' }}>
            <label className="row t2" style={{ gap: 6 }}>From <input type="date" className="inp" style={{ width: 'auto' }} value={actFrom} max={actTo || undefined} onChange={(e) => setActFrom(e.target.value)} /></label>
            <label className="row t2" style={{ gap: 6 }}>To <input type="date" className="inp" style={{ width: 'auto' }} value={actTo} min={actFrom || undefined} onChange={(e) => setActTo(e.target.value)} /></label>
            {actFrom || actTo ? <><button type="button" className="btn sm" onClick={() => { setActFrom(''); setActTo(''); }}>Clear dates</button>{whole ? <span className="t2">{shown.length} of {active.length}</span> : null}</> : null}
          </div>
          {!tlReady ? note : !sorted.length && whole ? <p className="mut" style={{ margin: 0 }}>{actFrom || actTo ? 'No activity on these dates.' : 'No activity yet.'}</p> : null}
          <Waiting value={wait || (!!q && !done)}><div className="tl">{(whole ? pager(pgA, sorted).items : sorted).map((a: any, i: number, all: any[]) => {
            const head = (x: any) => (x.pinned_by ? 'Pinned' : dayText(x.t));
            return (
              <Fragment key={entryKey(a)}>
                {i === 0 || head(all[i - 1]) !== head(a) ? <h3 style={{ margin: i ? '28px 0 10px' : '0 0 10px', padding: '0 14px', fontSize: 13, color: 'var(--mute)' }}>{head(a)}</h3> : null}
                <ActRow crm={crm} a={a} onAction={canWrite(session) ? actAction : undefined} canEdit={canWrite(session)} canDelete={owner} thread={threads.get(threadOf(a.text))} more={!whole} />
              </Fragment>
            );
          })}</div></Waiting>
          {whole ? pager(pgA, sorted).bar : tlReady ? moreBar : null}
        </div>
        {deleted.length ? (
          <div style={{ flex: '0 0 300px', background: 'var(--bg2, #f7f7f8)', borderRadius: 10, padding: '16px 14px', maxHeight: 600, overflowY: 'auto' }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 14, color: 'var(--mute)' }}>Deleted ({deleted.length})</h3>
            {deleted.sort((a: any, b: any) => (b.deleted?.at || 0) - (a.deleted?.at || 0)).map((a: any, i: number) => (
              <div key={a.dbId || i} style={{ padding: '10px 0', borderTop: i ? '1px solid var(--line)' : undefined, opacity: 0.7 }}>
                <div className="t2" style={{ overflowWrap: 'anywhere', fontSize: 13 }}><ActText text={a.text} /></div>
                <div className="t2" style={{ marginTop: 4, fontSize: 12, color: 'var(--mute)' }}>
                  {a.type}{a.by ? ' · ' + crm.h.user(a.by).name : ''} · {whenText(a.t)}
                </div>
                <div style={{ marginTop: 4, fontSize: 11, color: 'var(--err, #d32f2f)' }}>
                  Deleted by {a.deleted.name} · {whenText(a.deleted.at)}
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <Waiting value={wait}>
    <main className="view" onClick={onClick}>
      <div className="crumbs"><Link href="/">Home</Link> / <Link href="/deals">Deals</Link> / {d.id}{wait ? <span role="status"> · {some ? 'Loading…' : 'Getting ready…'}</span> : null}</div>
      <div className="ph" style={{ marginBottom: 0 }}>
        <div><h1>{d.business} <StageBadge crm={crm} id={d.stage} /> <PaperBadge crm={crm} d={d} />{((d as any).tags || []).map((t: string) => <span key={t} className="pill" style={{ marginLeft: 6, fontSize: 12, background: 'var(--accent-soft, #e0ecff)', color: 'var(--accent, #2563eb)', padding: '2px 8px', borderRadius: 999 }}>{t}</span>)}</h1>
          <p>{C.amountText(d)} · {d.product} · {d.industry} · {[d.city, d.state].filter(Boolean).join(', ')} · Created {C.fdate(d.created)} <SourceTags d={d} /></p></div>
        <div className="row">
          <button className="btn" data-act="holdup" disabled={wait} data-id={d.id} style={{ color: 'var(--acc)' }}>✦ What&apos;s holding this up?</button>
          <button className="btn" data-act="tab" data-v="activity">Log activity</button>
          <button className="btn pri" data-act="fund" disabled={wait} data-id={d.id}>Mark Funded</button>
          <LiveSelect key={d.id} value={d.stage} className="inp" data-act="stage" disabled={wait} data-id={d.id} aria-label="Move stage" style={{ height: 36, fontWeight: 600 }}>
            <Options items={S.stages.map((x: any) => [x.id, x.id === d.stage ? 'Stage: ' + x.name : 'Move to ' + x.name])} />
          </LiveSelect>
          <button className="btn ghost" data-act="del-deal" disabled={wait} data-id={d.id} aria-label="Archive deal">Archive</button>
        </div>
      </div>
      {checked === 'failed' ? <p className="t2" role="status" style={{ margin: '6px 0 0', color: 'var(--warn)' }}>{CHECKED.failed}</p> : CHECKED[checked] ? <div className="alert warn" role="alert" style={{ marginTop: 12 }}><div><b>{CHECKED[checked]}</b></div></div> : null}
      <div className={'stage ' + (s.type === 'won' ? 'won' : s.type === 'lost' ? 'lost' : '')}>
        {track.map((x: any) => (
          <button key={x.id} className={x.id === d.stage ? 'cur' : C.sIdx(S, x.id) < ci && s.type !== 'lost' ? 'done' : ''} data-act="setstage" disabled={wait} data-id={d.id} data-v={x.id} title={'Move to ' + x.name}><i />{x.name}</button>
        ))}
      </div>
      <div className="tabs">{tabs.map(([k, l, c]) => <TabBtn key={k} k={k} cur={tab} l={l} c={c} />)}</div>
      <AiReadBanner d={d} h={h} />
      {body}
    </main>
    </Waiting>
  );
}
