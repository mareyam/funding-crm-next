'use client';
import { usePager, pager } from '@/components/crm/Pager';
import { useEffect, useState } from 'react';
import { SourceTags } from '@/components/crm/SourceTags';
import * as C from '@/lib/crm/calc';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { setMine, useCrm, useMine, type Deal } from '@/lib/crm/store';
import { GmailBoard } from '@/components/crm/GmailBoard';
import { useSession } from '@/components/auth/SessionProvider';
import { Av, DocBar, Loading, Options, PageHead, PaperBadge, ScopeSeg, StageBadge, STAGE_COLOR } from '@/components/crm/ui';

type Mode = 'list' | 'board' | 'funnel';
const QUICK: [string, string][] = [['today', 'Created today'], ['docs', 'Missing documents'], ['stalled', 'Stalled'], ['lenders', 'With lenders'], ['offers', 'Offers waiting']];

// Deals: list / board / funnel, owner-stage-product filters, search, quick filters, Owner/My view.
// Rows and cards open the deal (data-go); board cards drag between stages (original drag handlers).
const NYD = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
const dayNY = (ms: number) => NYD.format(new Date(ms));
// quick date ranges → [from, to] as YYYY-MM-DD (New York)
function presetRange(k: string): [string, string] {
  const now = Date.now(), t = dayNY(now), [y, m] = t.split('-').map(Number);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (k === 'today') return [t, t];
  if (k === '7' || k === '30') return [dayNY(now - (+k - 1) * 864e5), t];
  if (k === 'month') return [`${y}-${pad(m)}-01`, t];
  if (k === 'lastmonth') { const ly = m === 1 ? y - 1 : y, lm = m === 1 ? 12 : m - 1; return [`${ly}-${pad(lm)}-01`, `${ly}-${pad(lm)}-${pad(new Date(ly, lm, 0).getDate())}`]; }
  if (k === 'year') return [`${y}-01-01`, t];
  return ['', ''];
}

export function DealsPage({ initialMode = 'list', initialProduct = '' }: { initialMode?: Mode; initialProduct?: string }) {
  const crm = useCrm();
  const pg = usePager();
  const mine = useMine();
  const session = useSession();
  const [mode, setMode] = useState<Mode>(initialMode);
  const sp = useSearchParams();
  const urlOwner = sp.get('owner') || '';
  const [owner, setOwner] = useState(urlOwner);
  const [ownerPicked, setOwnerPicked] = useState(!!urlOwner);
  // a Team link in the left menu opens Deals filtered to that person
  useEffect(() => { if (urlOwner) { setOwner(urlOwner); setOwnerPicked(true); setMine(false); } }, [urlOwner]);
  const [stageF, setStageF] = useState('');
  const [product, setProduct] = useState(initialProduct);
  const [q, setQ] = useState('');
  const [quick, setQuick] = useState('');
  const [month, setMonth] = useState(sp.get('month') || '');
  const [dateBy, setDateBy] = useState<'created' | 'activity' | 'funded'>('created');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  if (!crm) return <Loading />;
  const { S, h, c } = crm;
  const me = S.settings.user;

  // Same rule as the original VIEWS.deals override.
  const ownerF = mine ? me : owner === me && !ownerPicked ? '' : owner;

  // archived deals show only when the Archived stage is picked; a month shows every file worked that month (like the sheet's monthly tabs)
  let rows: Deal[] = S.deals.filter((d: Deal) => (!ownerF || d.owner === ownerF) && (stageF ? d.stage === stageF : !C.isArchived(d)) && (!product || d.product === product) && C.inMonth(d, month));
  if (q) { const ql = q.toLowerCase(); rows = rows.filter(d => (d.business + ' ' + d.id + ' ' + d.contact.name + ' ' + d.industry + ' ' + d.city).toLowerCase().includes(ql)); }
  const now = Date.now();
  // date filter: created date, last activity or funded date (New York days), From / To both optional
  if (from || to) {
    const inRange = (ms: number) => { if (!ms) return false; const k = dayNY(ms); return (!from || k >= from) && (!to || k <= to); };
    rows = rows.filter(d => dateBy === 'created' ? inRange(d.created) : dateBy === 'activity' ? inRange(h.last(d)) : C.fundsOf(d).some((f: any) => inRange(f.date)));
  }
  if (quick === 'today') rows = rows.filter(d => d.created >= h.startDay(now));
  if (quick === 'docs') rows = rows.filter(d => h.open(d) && h.missing(d).length);
  if (quick === 'stalled') rows = rows.filter(h.stalled);
  if (quick === 'lenders') rows = rows.filter(d => ['SUB', 'REV'].includes(d.stage));
  if (quick === 'offers') rows = rows.filter(d => d.stage === 'OFR');
  rows = [...rows].sort((a, b) => h.last(b) - h.last(a));

  const head = (
    <>
      <PageHead
        crumb="Pipeline"
        title="Deals"
        sub="Track pipeline value, stage progress and owner coverage."
        actions={<><button className="btn" data-act="export-csv">Export CSV</button><button className="btn pri" data-act="new-deal">+ New deal</button></>}
        extra={<ScopeSeg crm={crm} mine={mine} onChange={v => { setMine(v); if (!v && owner === me) setOwner(''); }} />}
      />
      <div className="filters">
        <div className="seg">
          <button className={mode === 'list' ? 'on' : ''} onClick={() => setMode('list')}>List · {S.deals.length}</button>
          <button className={mode === 'board' ? 'on' : ''} onClick={() => setMode('board')}>Board</button>
          <button className={mode === 'funnel' ? 'on' : ''} onClick={() => setMode('funnel')}>Funnel</button>
        </div>
        <select aria-label="Owner" value={ownerF} onChange={e => { const v = e.target.value; setOwner(v); setOwnerPicked(!!v); if (v !== me) setMine(false); }}>
          <option value="">Owner: anyone</option>
          <Options items={S.team.map((u: any) => [u.id, u.name] as [string, string])} />
        </select>
        <select aria-label="Stage" value={stageF} onChange={e => setStageF(e.target.value)}>
          <option value="">All stages</option>
          <Options items={S.stages.map((s: any) => [s.id, s.name] as [string, string])} />
        </select>
        <select aria-label="Product" value={product} onChange={e => setProduct(e.target.value)}>
          <option value="">Product: all</option>
          <Options items={c.PRODUCTS} />
        </select>
        <select aria-label="Month" value={month} onChange={e => setMonth(e.target.value)}>
          <option value="">Month: all</option>
          {C.monthsOf(S).map((k: string) => <option key={k} value={k}>{C.monthLabel(k)}</option>)}
        </select>
        <span className="row" style={{ gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <select aria-label="Date type" value={dateBy} onChange={e => setDateBy(e.target.value as any)}>
            <option value="created">Created date</option><option value="activity">Last activity</option><option value="funded">Funded date</option>
          </select>
          <input type="date" aria-label="From date" title="From" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} />
          <span className="mute">to</span>
          <input type="date" aria-label="To date" title="To" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} />
          <select aria-label="Date range" value="" onChange={e => { const [a, b] = presetRange(e.target.value); setFrom(a); setTo(b); }}>
            <option value="">Quick range…</option><option value="today">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option>
            <option value="month">This month</option><option value="lastmonth">Last month</option><option value="year">This year</option>
          </select>
          {from || to ? <button className="btn sm" onClick={() => { setFrom(''); setTo(''); }}>Clear dates</button> : null}
        </span>
        <input placeholder="Search deals" value={q} onChange={e => setQ(e.target.value)} aria-label="Search deals" />
      </div>
      <div className="filters">
        {QUICK.map(([k, l]) => <button key={k} className={'chip' + (quick === k ? ' on' : '')} onClick={() => setQuick(quick === k ? '' : k)}>{l}</button>)}
      </div>
    </>
  );

  // who funded the deal = the funder / lender of each funding (a lender saved only by name shows that name)
  const fundedBy = (d: any) => [...new Set(C.fundsOf(d).map((f: any) => (S.lenders.find((l: any) => l.id === f.lender) || { name: f.lender }).name).filter(Boolean))].join(', ');
  if (mode === 'board') {
    const cols = S.stages.filter((s: any) => s.type !== 'lost' || ['ONA', 'NAP', 'KIF'].includes(s.id));
    return (
      <main className="view">
        {head}
        <div className="board">
          {cols.map((s: any) => {
            const ds = rows.filter(d => d.stage === s.id);
            return (
              <div key={s.id} className="col" data-drop={s.id} style={STAGE_COLOR[s.id] ? { borderTop: `3px solid ${STAGE_COLOR[s.id]}` } : undefined}>
                <h3 style={STAGE_COLOR[s.id] ? { color: STAGE_COLOR[s.id] } : undefined}>{s.name} <small>{ds.length} · {h.short(ds.reduce((a, d) => a + C.dealAmount(d).v, 0))}</small></h3>
                {ds.map(d => (
                  <div key={d.id} className="kc" draggable="true" data-drag={d.id} data-go={'deal-' + d.id}>
                    <div className="t1">{d.business}{((d as any).tags || []).map((t: string) => <span key={t} style={{ background: 'var(--accent-soft, #e0ecff)', color: 'var(--accent, #2563eb)', padding: '1px 7px', borderRadius: 999, marginLeft: 4, fontSize: 11, fontWeight: 600 }}>{t}</span>)}</div>
                    <div className="t2">{d.id} · {d.product}</div>
                    <div className="row"><b>{C.amountText(d)}</b><Av crm={crm} id={d.owner} /></div>
                    {fundedBy(d) ? <div className="t2">Funder: {fundedBy(d)}</div> : null}
                    {h.open(d) && h.missing(d).length && h.sIdx(d.stage) >= 2 ? <div className="t2" style={{ color: 'var(--warn)' }}>{h.missing(d).length} docs missing</div> : null}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        <p className="note">Drag a card to another column to move its stage.</p>
        {session?.role === 'owner' ? <GmailBoard /> : null}
      </main>
    );
  }

  if (mode === 'funnel') {
    const st = S.stages.filter((s: any) => s.type !== 'lost');
    const reached = st.map((s: any) => ({
      s,
      n: rows.filter(d => (h.sIdx(d.stage) >= h.sIdx(s.id) && h.stage(d.stage).type !== 'lost') || (h.stage(d.stage).type === 'lost' && d.subs.length && h.sIdx(s.id) <= h.sIdx('SUB'))).length,
    }));
    const mx = Math.max(1, reached[0].n);
    return (
      <main className="view">
        {head}
        <div className="card">
          <h2 style={{ marginBottom: 10 }}>How far deals get</h2>
          {reached.map(({ s, n }: any) => (
            <Link key={s.id} href={`/deals?stage=${s.id}`} className="hbar" style={{ textDecoration: 'none', color: 'inherit', cursor: 'pointer' }}>
              <span>{s.name}</span>
              <span className="tr"><i style={{ width: `${(n / mx) * 100}%` }} /></span>
              <span className="num">{n} · {Math.round((n / mx) * 100)}%</span>
            </Link>
          ))}
        </div>
        {session?.role === 'owner' ? <GmailBoard /> : null}
      </main>
    );
  }

  return (
    <main className="view">
      {head}
      <div className="tw">
        <table className="stack">
          <thead><tr><th>#</th><th>Deal</th><th>Stage</th><th>Paper</th><th>Product</th><th className="num">Amount</th><th>File</th><th className="num mny">Est. comm.</th><th>Owner</th><th>Last activity</th></tr></thead>
          <tbody>
            {rows.length ? pager(pg, rows).items.map((d, i) => (
              <tr key={d.id} className="lk" data-go={'deal-' + d.id}>
                <td className="t2">{i + 1}</td>
                <td><div className="t1">{d.business}{((d as any).tags || []).map((t: string) => <span key={t} style={{ background: 'var(--accent-soft, #e0ecff)', color: 'var(--accent, #2563eb)', padding: '1px 7px', borderRadius: 999, marginLeft: 4, fontSize: 11, fontWeight: 600 }}>{t}</span>)}<SourceTags d={d} /></div><div className="t2">{d.id} · {d.industry} · {[d.city, d.state].filter(Boolean).join(', ')}</div></td>
                <td><StageBadge crm={crm} id={d.stage} /></td>
                <td><PaperBadge crm={crm} d={d} /></td>
                <td>{d.product}</td>
                <td className="num"><b>{C.amountText(d)}</b><div className="t2">{Math.round(h.stage(d.stage).prob * 100)}%</div></td>
                <td><DocBar crm={crm} d={d} /></td>
                <td className="num mny">{h.money(h.estComm(d))}<div className="t2">{d.funding ? 'earned' : 'estimate'}</div></td>
                <td><span className="row" style={{ flexWrap: 'nowrap' }}><Av crm={crm} id={d.owner} /><span className="t2">{h.user(d.owner).name.split(' ')[0]}</span></span>{fundedBy(d) ? <div className="t2">funder: {fundedBy(d)}</div> : null}</td>
                <td className="t2">{h.ago(h.last(d))}</td>
              </tr>
            )) : <tr><td colSpan={10} className="empty">No deals match these filters.</td></tr>}
          </tbody>
        </table>
        {pager(pg, rows).bar}
      </div>
      {session?.role === 'owner' ? <GmailBoard /> : null}
    </main>
  );
}
