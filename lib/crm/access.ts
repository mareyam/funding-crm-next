// The 6 roles (user, 12/23) and what each may do. The database checks the same rules (supabase/migrations/20261223000044_permissions.sql);
// this file decides what the pages and server routes show. Roles are given on the Permissions page.
export type Access = 'global_admin' | 'admin' | 'manager' | 'rep' | 'processor' | 'accounting' | 'viewer';

export const ROLES: { id: Access; name: string; can: string; cannot: string }[] = [
  { id: 'global_admin', name: 'Global Admin / Owner', can: 'Everything: people, settings, lenders, commissions, PSF, exports, delete', cannot: '—' },
  { id: 'admin', name: 'Admin / Operations Manager', can: 'See and edit all deals, assign, lenders, automations, settings, reports', cannot: 'Delete, export, commissions, PSF, roles' },
  { id: 'manager', name: 'Sales Manager / Team Lead', can: 'See and edit all deals, assign leads, team numbers, offers', cannot: 'Delete, export, settings, commissions, PSF' },
  { id: 'rep', name: 'Sales Rep / Funding Advisor', can: 'Only their own leads and deals: notes, documents, stages, calls', cannot: "Other reps' deals, delete, export, settings, commissions, PSF" },
  { id: 'processor', name: 'Back Office / Processor', can: 'All deals: scrub, submit to lenders, log answers, upload', cannot: 'Assign, delete, export, settings, commissions, PSF' },
  { id: 'accounting', name: 'Accounting', can: 'Funded deals, commissions and PSF, read only', cannot: 'Change anything, export, deals that are not funded' },
  { id: 'viewer', name: 'Read-only', can: 'See deals, dashboards and reports', cannot: 'Change anything, export, commissions, PSF' },
];
export const roleName = (a?: string | null) => ROLES.find((r) => r.id === a)?.name || 'Sales Rep / Funding Advisor';

type Who = { access?: string | null } | null | undefined;
const has = (w: Who, list: Access[]) => !!w && list.includes(w.access as Access);
export const isGlobal = (w: Who) => has(w, ['global_admin']);
export const canSettings = (w: Who) => has(w, ['global_admin', 'admin']);
export const canAssign = (w: Who) => has(w, ['global_admin', 'admin', 'manager']);
export const canEditAll = (w: Who) => has(w, ['global_admin', 'admin', 'manager', 'processor']);
export const canWrite = (w: Who) => has(w, ['global_admin', 'admin', 'manager', 'rep', 'processor']);
/** Commissions, PSF and the funded cards on Home. */
export const canMoney = (w: Who) => has(w, ['global_admin', 'accounting']);

// The Permissions page shows only to these two logins, and only while they are Global Admin.
const PERMISSIONS_EMAILS = ['info@allstatefundpros.com', 'christine@allstatefundpros.com'];
export const canPermissions = (w: ({ access?: string | null; email?: string | null }) | null | undefined) =>
  isGlobal(w) && PERMISSIONS_EMAILS.includes(String(w?.email || '').trim().toLowerCase());
