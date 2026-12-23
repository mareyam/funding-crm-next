'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useSession } from '@/components/auth/SessionProvider';
import { canMoney } from '@/lib/crm/access';
import Link from 'next/link';
import { useCrm } from '@/lib/crm/store';
import { Loading, PageHead, dealHref } from '@/components/crm/ui';
import * as C from '@/lib/crm/calc';
import { SequenceCampaigns } from '@/components/crm/SequenceCampaigns';
import { SOURCES } from '@/components/pages/ReportsPage';
import { SocialMedia } from '@/components/social/SocialMedia';

// Marketing & campaigns (original marketing()). Tab and SMS selection belong to the original code; every
// button, switch, spend box and the SMS form keep the original actions and form ids.
const BADGE2 = (s: string) => ['Connected', 'Success', 'Active', 'Completed'].includes(s) ? 'b-good' : ['Failed', 'Bad number', 'Not interested'].includes(s) ? 'b-bad' : ['Paused', 'Callback requested', 'Left voicemail', 'Draft', 'Ready'].includes(s) ? 'b-warn' : '';
const Kpis = ({ items }: { items: [string, string | number, string][] }) => (
  <div className="grid g4" style={{ marginBottom: 14 }}>{items.map(([a, b, c]) => <div key={a} className="card kpi"><small>{a}</small><b>{b}</b><span>{c}</span></div>)}</div>
);

export function MarketingPage() {
  const ses = useSession();
  const crm = useCrm();
  if (!crm) return <Loading />;
  const S = crm.S as any, h = crm.h, DAY = crm.c.DAY, tab = crm.ui.getMkTab(), aud = crm.ui.aud();
  const now = Date.now(), d30 = now - 30 * DAY, spend = S.ads.reduce((a: number, x: any) => a + (+x.spend || 0), 0);
  const L30 = S.leads.filter((l: any) => l.created >= d30).length + S.deals.filter((d: any) => d.created >= d30).length;
  const A30 = S.deals.filter((d: any) => d.created >= d30).length;
  const F30 = C.fundingRows(S).filter((d: any) => d.funding.date >= d30), C30 = F30.reduce((a: number, d: any) => a + d.funding.commission, 0);
  const srcRows = SOURCES.map((s) => {
    const ls = S.leads.filter((l: any) => l.source === s), ds = S.deals.filter((d: any) => d.source === s), sub = ds.filter((d: any) => d.subs.length), fd = C.fundingRowsOf(ds);
    const sp = S.ads.filter((a: any) => a.source === s).reduce((a: number, x: any) => a + (+x.spend || 0), 0), cm = fd.reduce((a: number, d: any) => a + d.funding.commission, 0);
    return { s, l: ls.length + ds.length, a: ds.length, sub: sub.length, f: fd.length, v: fd.reduce((a: number, d: any) => a + d.funding.amount, 0), cm, sp };
  }).filter((x) => x.l);

  const tabs = (
    <div className="tabs">
      {([['overview', 'Overview'], ['campaigns', 'Campaigns', S.campaigns.length], ['social', 'Social media'], ['audiences', 'Audiences', aud.length], ['sms', 'SMS', S.convos.length], ['ads', 'Ads', S.ads.length], ['sources', 'Lead sources'], ['attribution', 'Attribution']] as [string, string, number?][]).map(([k, l, c]) => (
        <button key={k} className={tab === k ? 'on' : ''} data-act="mk-tab" data-v={k}>{l}{c !== undefined ? <span className="c">{c}</span> : null}</button>
      ))}
    </div>
  );
  const head = (
    <PageHead crumb="Work" title="Marketing & campaigns" sub="Lead sources, campaigns and follow-up, measured by applications and funded deals, not clicks." extra={tabs}
      actions={<><button className="btn" data-act="mk-ai" style={{ color: 'var(--acc)' }}>✦ Build with Copilot</button><button className="btn pri" data-act="mk-new">+ New campaign</button></>} />
  );

  let body: React.ReactNode;
  if (tab === 'overview') {
    const rows = [...srcRows].sort((a, b) => b.v - a.v), top = rows[0]?.v || 0;
    body = (
      <>
        <Kpis items={[['Leads, last 30 days', L30, 'leads and direct applications'], ['Ad spend', h.money(spend), 'across ' + S.ads.length + ' channels'], ['Cost per lead', h.money(L30 ? spend / L30 : 0), 'spend ÷ leads'], ['Applications', A30, 'last 30 days']]} />
        <Kpis items={[['Funded deals', F30.length, 'last 30 days'], ...(canMoney(ses) ? [['Commission', h.money(C30), 'from those deals'] as [string, any, string]] : []), ['Cost per funded deal', h.money(F30.length ? spend / F30.length : 0), 'spend ÷ funded'], ...(canMoney(ses) ? [['Marketing return', (spend ? (C30 / spend).toFixed(2) : '0') + '×', 'commission ÷ spend'] as [string, any, string]] : [])]} />
        <div className="card"><h2 style={{ marginBottom: 10 }}>Funded volume by source</h2>
          {rows.map((x) => <div key={x.s} className="hbar"><span>{x.s}</span><span className="tr"><i style={{ width: (top ? x.v / top * 100 : 0) + '%' }} /></span><span className="num">{h.short(x.v)}</span></div>)}
        </div>
      </>
    );
  } else if (tab === 'campaigns') {
    body = (
      <>
        {ses?.role === 'owner' ? <SequenceCampaigns aud={aud} stages={S.stages} /> : null}
        <h2 style={{ margin: '0 0 10px' }}>Other campaigns</h2>
        <div className="tw"><table className="stack">
          <thead><tr><th>Campaign</th><th>Channel</th><th>Audience</th><th>Status</th><th className="num">Sent</th><th className="num">Replies</th><th className="num">Applications</th><th>Created</th><th></th></tr></thead>
          <tbody>{S.campaigns.map((c: any) => (
            <tr key={c.id}>
              <td><div className="t1">{c.name}</div><div className="t2">{c.msg.slice(0, 70)}{c.msg.length > 70 ? '…' : ''}</div></td>
              <td>{c.ch}</td><td>{crm.ui.audName(c.aud)} <span className="t2">({crm.ui.audCount(c.aud)})</span></td>
              <td><span className={'badge ' + BADGE2(c.status)}>{c.status}</span></td>
              <td className="num">{c.sent}</td><td className="num">{c.replies}</td><td className="num">{c.apps}</td><td className="t2">{C.fdate(c.created)}</td>
              <td><div className="row" style={{ flexWrap: 'nowrap' }}>
                {c.status === 'Active' ? <button className="btn sm" data-act="mk-pause" data-id={c.id}>Pause</button> : c.status !== 'Completed' ? <button className="btn sm pri" data-act="mk-launch" data-id={c.id}>Launch</button> : null}
                <button className="btn sm" data-act="mk-edit" data-id={c.id}>Edit</button>
              </div></td>
            </tr>
          ))}</tbody>
        </table></div>
        <p className="note">These campaigns only count: launching queues the audience and counts it as sent. Real delivery needs an SMS or email provider wired up to this CRM.</p>
      </>
    );
  } else if (tab === 'social') {
    body = <SocialMedia inside />;
  } else if (tab === 'audiences') {
    body = (
      <>
        <div className="tw"><table className="stack">
          <thead><tr><th>Audience</th><th className="num">People</th><th>Who</th><th>Used by</th><th></th></tr></thead>
          <tbody>{aud.map(([k, l, r]) => (
            <tr key={k}><td className="t1">{l}</td><td className="num">{r.length}</td>
              <td className="t2">{r.slice(0, 3).map((x: any) => x.business).join(', ')}{r.length > 3 ? '…' : ''}</td>
              <td className="t2">{S.campaigns.filter((c: any) => c.aud === k).map((c: any) => c.name).join(', ')}</td>
              <td><button className="btn sm" data-act="mk-aud" data-v={k}>View</button></td></tr>
          ))}</tbody>
        </table></div>
        <p className="note">Audiences update themselves from your leads and deals.</p>
      </>
    );
  } else if (tab === 'sms') {
    const c = S.convos.find((x: any) => x.id === crm.ui.getSmsSel()) || S.convos[0];
    body = (
      <div className="split" style={{ gridTemplateColumns: '300px minmax(0,1fr)' }}>
        <div className="card list" style={{ padding: '8px 14px' }}>
          {S.convos.length ? S.convos.map((x: any) => {
            const m = x.msgs[x.msgs.length - 1];
            return (
              <div key={x.id} style={{ cursor: 'pointer', ...(c && x.id === c.id ? { background: 'var(--soft)', margin: '0 -14px', padding: '10px 14px' } : {}) }} data-act="sms-sel" data-id={x.id}>
                <div style={{ flex: 1 }}><div className="t1">{x.name}</div><div className="t2">{m ? m.text.slice(0, 44) : ''}</div></div>
                <span className="t2">{m ? h.ago(m.t) : ''}</span>
              </div>
            );
          }) : <p className="mute">No conversations.</p>}
        </div>
        <div className="card">{c ? (
          <>
            <div className="hd"><h2>{c.name}</h2><span className="t2">{c.phone}{c.deal && h.deal(c.deal) ? <> · <Link href={dealHref(c.deal)}>{h.deal(c.deal).business}</Link></> : null}</span></div>
            <div className="thread">{c.msgs.map((m: any, i: number) => (
              <div key={i} className={'msg ' + (m.dir === 'out' ? 'out' : '')}>{m.text}<small>{m.ch || 'SMS'} · {h.ago(m.t)}{m.dir === 'out' ? ' · saved here' : ''}</small></div>
            ))}</div>
            <form id="smsform" data-id={c.id} className="row" style={{ marginTop: 12 }}><input name="text" className="inp" style={{ flex: 1 }} placeholder="Text message" required aria-label="Message" /><button className="btn pri">Send</button></form>
          </>
        ) : <p className="mute">No conversation selected.</p>}</div>
      </div>
    );
  } else if (tab === 'ads') {
    body = (
      <>
        <div className="row" style={{ marginBottom: 12 }}><button className="btn" data-act="ad-add">+ Add ad channel</button></div>
        <div className="tw"><table className="stack">
          <thead><tr><th>Channel</th><th>Source</th><th>Active</th><th className="num">Spend ($)</th><th className="num">Leads</th><th className="num">Cost per lead</th><th className="num">Funded</th><th className="num mny">Commission</th><th className="num mny">Return</th></tr></thead>
          <tbody>{S.ads.map((a: any) => {
            const x = srcRows.find((r) => r.s === a.source) || { l: 0, f: 0, cm: 0 };
            return (
              <tr key={a.id}>
                <td><div className="t1">{a.name}</div><div className="t2">{a.platform}</div></td><td>{a.source}</td>
                <td><button className={'toggle' + (a.active ? ' on' : '')} data-act="ad-on" data-id={a.id} aria-label="Toggle" aria-pressed={a.active ? 'true' : 'false'} /></td>
                <td className="num"><input key={String(a.spend)} className="inp" type="number" min="0" style={{ width: 110, textAlign: 'right' }} defaultValue={a.spend} data-act="ad-spend" data-id={a.id} aria-label="Spend" /></td>
                <td className="num">{x.l}</td><td className="num">{h.money(x.l ? a.spend / x.l : 0)}</td><td className="num">{x.f}</td><td className="num mny">{h.money(x.cm)}</td>
                <td className="num mny">{a.spend ? (x.cm / a.spend).toFixed(2) + '×' : ''}</td>
              </tr>
            );
          })}</tbody>
        </table></div>
        <p className="note">Enter spend by hand, or connect Google Ads / Facebook Lead Ads later.</p>
      </>
    );
  } else if (tab === 'sources') {
    body = (
      <div className="tw"><table className="stack">
        <thead><tr><th>Source</th><th className="num">Leads</th><th className="num">Applications</th><th className="num">Lead → app</th><th className="num">Funded</th><th className="num">Volume</th><th className="num mny">Commission</th></tr></thead>
        <tbody>{srcRows.map((x) => <tr key={x.s}><td className="t1">{x.s}</td><td className="num">{x.l}</td><td className="num">{x.a}</td><td className="num">{Math.round(x.a / x.l * 100)}%</td><td className="num">{x.f}</td><td className="num">{h.short(x.v)}</td><td className="num mny">{h.money(x.cm)}</td></tr>)}</tbody>
      </table></div>
    );
  } else {
    body = (
      <>
        <div className="tw"><table className="stack">
          <thead><tr><th>Source</th><th className="num">Spend</th><th className="num">Leads</th><th className="num">Applications</th><th className="num">Submitted</th><th className="num">Funded</th><th className="num mny">Commission</th><th className="num">Cost / funded</th><th className="num mny">Return</th></tr></thead>
          <tbody>{srcRows.map((x) => (
            <tr key={x.s}><td className="t1">{x.s}</td><td className="num">{h.money(x.sp)}</td><td className="num">{x.l}</td><td className="num">{x.a}</td><td className="num">{x.sub}</td><td className="num">{x.f}</td><td className="num mny">{h.money(x.cm)}</td>
              <td className="num">{x.f && x.sp ? h.money(x.sp / x.f) : '—'}</td><td className="num mny">{x.sp ? (x.cm / x.sp).toFixed(2) + '×' : '—'}</td></tr>
          ))}</tbody>
        </table></div>
        <p className="note">Each funded deal is credited to the source on its record (first touch).</p>
      </>
    );
  }
  return <main className="view">{head}{body}</main>;
}
