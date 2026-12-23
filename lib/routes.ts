// Every page of the original CRM, in sidebar order. Paths map 1:1 to the original hash routes
// (#deals -> /deals, #deal-D-1001 -> /deals/D-1001). Used for metadata and route validation.
export type CrmRoute = { slug: string; label: string; group: string };

export const CRM_ROUTES: CrmRoute[] = [
  { slug: 'home', label: 'Home', group: '' },
  { slug: 'intake', label: 'Intake', group: '' },
  { slug: 'leads', label: 'Leads', group: 'Pipeline' },
  { slug: 'deals', label: 'Deals', group: 'Pipeline' },
  { slug: 'fit', label: 'Lender fit', group: 'Lending' },
  { slug: 'lenders', label: 'Lender network', group: 'Lending' },
  { slug: 'documents', label: 'Documents', group: 'Lending' },
  { slug: 'submissions', label: 'Submissions', group: 'Lending' },
  { slug: 'offers', label: 'Offers & funding', group: 'Lending' },
  { slug: 'rules', label: 'Eligibility rules', group: 'Lending' },
  { slug: 'tasks', label: 'Tasks', group: 'Work' },
  { slug: 'dialer', label: 'Dialer', group: 'Work' },
  { slug: 'marketing', label: 'Marketing', group: 'Work' },
  { slug: 'social-media', label: 'Social media', group: 'Work' },
  { slug: 'contacts', label: 'Contacts', group: 'Work' },
  { slug: 'calendar', label: 'Calendar', group: 'Work' },
  { slug: 'commissions', label: 'Commissions', group: 'Work' },
  { slug: 'reports', label: 'Reports', group: 'Work' },
  { slug: 'workflows', label: 'Automations', group: 'Workflows' },
  { slug: 'runs', label: 'Run log', group: 'Workflows' },
  { slug: 'dlq', label: 'Dead letters', group: 'Workflows' },
  { slug: 'setup', label: 'Setup guide', group: 'Workspace' },
  { slug: 'settings', label: 'Settings', group: 'Workspace' },
];

// Detail routes the original also supports: deal-<id>, lend-<id>, up-<id>, doc-<id>, lenderopen-<id>.
const DETAIL = /^(deal|lend|up|doc|lenderopen)-.+$/;

export function isKnownPath(segments: string[] = []): boolean {
  if (segments.length === 0) return true;
  const [first, second] = segments;
  if (first === 'deals' && second && segments.length === 2) return true;
  if (segments.length !== 1) return false;
  return CRM_ROUTES.some(r => r.slug === first) || DETAIL.test(decodeURIComponent(first));
}

export function labelFor(segments: string[] = []): string {
  if (segments.length === 0) return 'Home';
  if (segments[0] === 'deals' && segments[1]) return 'Deal';
  // The original titles its link pages (merchant upload, lender decision, document review) as Home.
  if (/^(up|lend|doc)-/.test(decodeURIComponent(segments[0]))) return 'Home';
  return CRM_ROUTES.find(r => r.slug === segments[0])?.label ?? 'Allstate Fund Pros CRM';
}
