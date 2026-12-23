'use client';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useCrm, type Crm } from '@/lib/crm/store';
import { IC } from '@/lib/crm/icons';
import { useSession } from '@/components/auth/SessionProvider';
import { canMoney, canPermissions, canSettings } from '@/lib/crm/access';

// Left sidebar, rebuilt in React from the original navHTML(): same groups, order, icons,
// live badge counts, product Spaces and the day/night switch.
// Temporarily switched off until checked (user, 12/19): shown greyed out, hover says "not verified".
const OFF = new Set(['intake', 'leads', 'documents', 'workflows', 'runs', 'dlq']);
// Only these two can see "Google Sheets & Gmail" (connect Google).
const GOOGLE_EMAILS = ['info@allstatefundpros.com', 'christine@allstatefundpros.com'];
const SPACE_COLORS = ['#7dd3d8', '#f9a08b', '#a78bca', '#e6a3a8', '#9cc58a', '#e8c46b', '#9db4e8', '#d6b48a'];

type Badge = { v: number; hot?: boolean } | null;

function counts(crm: Crm) {
  const { S, h, c } = crm;
  const endToday = h.startDay(Date.now()) + c.DAY - 1;
  const n = (v: number, hot = false): Badge => (v ? { v, hot } : null);
  return {
    intake: n((S.intake || []).filter((i: any) => i.status !== 'Completed').length),
    leads: n(S.leads.filter((l: any) => l.status === 'New').length),
    documents: n(S.deals.filter((d: any) => h.open(d) && h.missing(d).length && h.sIdx(d.stage) >= h.sIdx('APP')).length),
    tasks: n(S.tasks.filter((t: any) => !t.done && h.parseDay(t.due) <= endToday).length, true),
    dialer: n((S.voicemails || []).filter((v: any) => !v.heard).length),
    dlq: n((S.runs || []).filter((r: any) => r.status === 'Failed').length, true),
  } as Record<string, Badge>;
}

function Icon({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: IC[name] || '' }} />
  );
}

export function Sidebar() {
  const crm = useCrm();
  const pathname = usePathname();
  const search = useSearchParams();
  const cur = pathname === '/' ? 'home' : pathname.split('/')[1];
  const session = useSession();
  const b = crm ? counts(crm) : {};

  const it = (slug: string, label: string, icon: string, badge?: Badge) => OFF.has(slug) ? (
    <span key={slug} className="off" title="not verified" aria-disabled="true">
      <Icon name={icon} />
      {label}
    </span>
  ) : (
    <Link key={slug} href={slug === 'home' ? '/' : '/' + slug} className={cur === slug ? 'on' : ''}>
      <Icon name={icon} />
      {label}
      {badge ? <span className={'n' + (badge.hot ? ' hot' : '')}>{badge.v}</span> : null}
    </Link>
  );

  const theme = crm?.S.settings.theme || (typeof window !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

  return (
    <aside className="side">
      <div className="brand">
        <div className="logo">F</div>
        <div>
          <b>Allstate Fund Pros CRM</b>
          <small>Broker pipeline</small>
        </div>
      </div>
      <div className="ws">
        <small>Workspace</small>
        <b id="wsName">{crm ? crm.S.settings.company : 'Allstate Fund Pros CRM'}</b>
      </div>
      <nav className="nav" id="nav">
        {crm && (
          <>
            {it('home', 'Home', 'home')}
            {it('intake', 'Intake', 'intake', b.intake)}
            {it('jotform', 'Jotform submissions', 'intake')}
            <div className="grp">Pipeline</div>
            {it('leads', 'Leads', 'leads', b.leads)}
            {it('deals', 'Deals', 'deals')}
            <div className="grp">Lending</div>
            {it('fit', 'Lender fit', 'fit')}
            {it('lenders', 'Lender network', 'lenders')}
            {it('documents', 'Documents', 'documents', b.documents)}
            {it('submissions', 'Submissions', 'submissions')}
            {it('offers', 'Offers & funding', 'offers')}
            {it('rules', 'Eligibility rules', 'rules')}
            <div className="grp">Work</div>
            {it('tasks', 'Tasks', 'tasks', b.tasks)}
            {it('dialer', 'Dialer', 'dialer', b.dialer)}
            {it('marketing', 'Marketing', 'marketing')}
            {it('social-media', 'Social media', 'marketing')}
            {session?.role === 'owner' ? it('nurture', 'Nurture Sequence', 'marketing') : null}
            {it('contacts', 'Contacts', 'leads')}
            {it('calendar', 'Calendar', 'tasks')}
            {canMoney(session) ? it('commissions', 'Commissions', 'commissions') : null}
            {it('reports', 'Reports', 'reports')}
            <div className="grp">Workflows</div>
            {it('workflows', 'Automations', 'workflows')}
            {it('runs', 'Run log', 'runs')}
            {it('dlq', 'Dead letters', 'dlq', b.dlq)}
            {it('changes', 'Version control', 'runs')}
            <div className="grp">Spaces</div>
            {crm.c.PRODUCTS.map((p, i) => {
              const n = crm.S.deals.filter((d: any) => crm.h.open(d) && (d.product || 'MCA') === p).length;
              const on = cur === 'deals' && search.get('product') === p;
              return (
                <Link key={p} href={`/deals?product=${encodeURIComponent(p)}&mode=board`} className={on ? 'on' : ''}>
                  <span style={{ width: 14, height: 14, borderRadius: 4, flex: '0 0 14px', background: SPACE_COLORS[i % 8] }} />
                  {p} pipeline{n ? <span className="n">{n}</span> : null}
                </Link>
              );
            })}
            <div className="grp">Team</div>
            {(crm.S.team || []).map((u: any) => {
              const n = crm.S.deals.filter((d: any) => crm.h.open(d) && d.owner === u.id).length;
              const on = cur === 'deals' && search.get('owner') === u.id;
              return (
                <Link key={u.id} href={`/deals?owner=${encodeURIComponent(u.id)}`} className={on ? 'on' : ''} title={`${u.name}: open deals`}>
                  <span style={{ width: 18, height: 18, borderRadius: 9, flex: '0 0 18px', background: u.color || '#2f6bff', color: '#fff', fontSize: 10, fontWeight: 700, display: 'grid', placeItems: 'center' }}>{String(u.name || '?').trim().charAt(0).toUpperCase()}</span>
                  {u.name}{u.id === crm.S.settings.user ? ' (you)' : ''}{n ? <span className="n">{n}</span> : null}
                </Link>
              );
            })}
            <div className="grp">Workspace</div>
            {canSettings(session) ? it('setup', 'Setup guide', 'rules') : null}
            {canSettings(session) ? it('settings', 'Settings', 'settings') : null}
            {canPermissions(session) ? it('permissions', 'Permissions', 'settings') : null}
            {GOOGLE_EMAILS.includes(String(session?.email || '').toLowerCase()) ? it('google', 'Google Sheets & Gmail', 'intake') : null}
            <div className="row" style={{ padding: '12px 10px', gap: 6 }}>
              <button className={'btn sm' + (theme === 'dark' ? ' pri' : '')} data-act="theme" data-v="dark" title="Night view" aria-label="Night view">☾ Night</button>
              <button className={'btn sm' + (theme === 'light' ? ' pri' : '')} data-act="theme" data-v="light" title="Day view" aria-label="Day view">☀ Day</button>
            </div>
          </>
        )}
      </nav>
    </aside>
  );
}
