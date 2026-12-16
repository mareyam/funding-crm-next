import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CRM_ROUTES, isKnownPath, labelFor } from '@/lib/routes';
import { EngineView } from '@/components/shell/EngineView';
import { DocReviewPage, LenderLinkPage, UploadLinkPage } from '@/components/pages/LinkPages';

// Catch-all for CRM pages without their own route folder: /fit, /lenders, /documents, /settings, ...
// Pages without a React route of their own are drawn by the original engine inside <EngineView>.
// These have their own React routes (app/<slug>/page.tsx).
const REACT_PAGES = new Set(['home', 'leads', 'deals', 'contacts', 'intake', 'tasks', 'calendar']);

type Props = { params: Promise<{ slug?: string[] }> };

export function generateStaticParams() {
  return CRM_ROUTES.filter(r => !REACT_PAGES.has(r.slug)).map(r => ({ slug: [r.slug] }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return { title: `${labelFor(slug)} · Allstate Fund Pros CRM` };
}

export default async function CrmPage({ params }: Props) {
  const { slug } = await params;
  if (!isKnownPath(slug)) notFound();
  // Merchant upload, lender decision and document review links are React pages; anything else left falls back to the engine.
  const seg = decodeURIComponent(slug?.[0] ?? ''), m = seg.match(/^(up|lend|doc)-(.+)$/);
  if (m && slug?.length === 1) {
    if (m[1] === 'up') return <UploadLinkPage id={m[2]} />;
    if (m[1] === 'lend') return <LenderLinkPage arg={m[2]} />;
    return <DocReviewPage id={m[2]} />;
  }
  return <EngineView />;
}
