'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
// Nurture Sequence overview: one card per automation (like GHL Automations). Each opens its own page.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PageHead } from '@/components/crm/ui';
import { EmailWorkflowList } from '@/components/crm/EmailWorkflowList';

const ITEMS = [
  { href: '/nurture/offer', seq: 'offer', title: 'Offer follow-up (14 days)', sub: 'Merchants who had an offer but did not fund · 6 emails' },
  { href: '/nurture/statements', seq: 'statements', title: 'Get bank statements (4 weeks)', sub: '7 groups · 8 emails, max 2 a week, weekdays' },
  { href: '/nurture/stages?grp=stage_docs', seq: 'stage_docs', title: 'Missing Bank Statements (7 days)', sub: '7 emails · 1 per weekday · added by themselves · nothing sent before Approve' },
  { href: '/nurture/stages?grp=stage_ona', seq: 'stage_ona', title: 'Offer Not Accepted (7 days)', sub: '7 emails · 1 per weekday · added by themselves · nothing sent before Approve' },
  { href: '/nurture/stages?grp=stage_review', seq: 'stage_review', title: 'In Underwriting (1 email)', sub: 'Deals submitted or under review · asks for driver\'s license if missing' },
  { href: '/nurture/stages?grp=stage_accepted', seq: 'stage_accepted', title: 'Offer Accepted (1 email)', sub: 'Congratulations + get ready for the agreement' },
  { href: '/nurture/stages?grp=stage_funded', seq: 'stage_funded', title: 'Funded (90 days)', sub: '5 emails · days 1, 7, 30, 60, 90 · added by themselves · nothing sent before Approve' },
  { href: '/nurture/renewal', seq: 'renewal', title: 'Renewal follow-up (14 days)', sub: 'Funded merchants at their renewal date (50% of the term) · 5 emails · added by themselves' },
  { href: '/nurture/lender-outreach', seq: 'lender_outreach', title: 'New Lender Outreach (21 days)', sub: 'Lenders you have never submitted to · 5 emails · days 1, 3, 7, 14, 21 · nothing sent before Approve' },
];

export function NurtureOverview() {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('seq') === 'statements') { window.location.replace('/nurture/statements'); return; } // old links
    fetch('/api/nurture', { cache: 'no-store' }).then(async (r) => { const j = await r.json().catch(() => ({})); if (r.ok) setData(j); else setErr(j?.error || `Error ${r.status}`); });
  }, []);
  return (
    <main className="view">
      <PageHead crumb="Nurture Sequence" title="Nurture Sequence" sub="Build your own email workflow, or open an existing automation" />
      <EmailWorkflowList />
      <h2 style={{ fontSize: 18, margin: '0 0 10px' }}>Existing automations</h2>
      {err ? <div className="alert warn" role="alert"><span>{err}</span></div> : null}
      {data?.missingEmail?.length > 0 && (
        <div className="alert warn" style={{ maxWidth: 900, flexDirection: 'column', alignItems: 'stretch' }}>
          <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 8, color: 'var(--warn)' }}>
            {data.missingEmail.length} deal{data.missingEmail.length > 1 ? 's' : ''} can&apos;t be enrolled &mdash; no email on file
          </div>
          <div style={{ display: 'grid', gap: 6 }}>
            {(data.missingEmail as any[]).map((d: any) => (
              <Link key={d.id} href={`/deals/${d.code}`} className="row" style={{ gap: 10, alignItems: 'center', fontSize: 14, textDecoration: 'none', color: 'inherit', padding: '4px 0', borderRadius: 6 }}>
                <span style={{ fontWeight: 500, color: 'var(--acc)' }}>{d.code}</span>
                <span style={{ flex: 1 }}>{d.business}{d.contact_name ? ` \u00b7 ${d.contact_name}` : ''}</span>
                <span className="badge" style={{ fontSize: 12 }}>{d.stage}</span>
                <span className="mute" style={{ fontSize: 12 }}>&rarr; {d.sequence}</span>
              </Link>
            ))}
          </div>
          <div className="mute" style={{ fontSize: 12, marginTop: 8 }}>Add an email to these deals and they&apos;ll be enrolled automatically on the next run.</div>
        </div>
      )}
      <div style={{ display: 'grid', gap: 12, maxWidth: 900 }}>
        {ITEMS.map((it) => {
          const st = data?.stats?.[it.seq];
          return (
            <Link key={it.href} href={it.href} className="card" style={{ margin: 0, padding: '18px 20px', display: 'flex', alignItems: 'center', gap: 14, textDecoration: 'none', color: 'inherit' }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 18, fontWeight: 600 }}>{it.title}</div>
                <div className="mute" style={{ marginTop: 4 }}>{it.sub}{st ? ` · ${st.eligible} eligible merchants` : ''}</div>
                {st ? <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                  <span className="badge">{st.active} active</span><span className="badge">{st.sent} emails sent</span><span className="badge">{st.replies} replies</span>
                </div> : !err ? <div className="row" style={{ gap: 6, marginTop: 8, alignItems: 'center' }}>
                  <span className="spinner" /><span className="mute" style={{ fontSize: 13 }}>Loading merchants…</span>
                  <span className="skel" style={{ width: 70, height: 18 }} /><span className="skel" style={{ width: 90, height: 18 }} /><span className="skel" style={{ width: 70, height: 18 }} />
                </div> : null}
              </div>
              <span aria-hidden style={{ fontSize: 22 }}>›</span>
            </Link>
          );
        })}
      </div>
    </main>
  );
}
