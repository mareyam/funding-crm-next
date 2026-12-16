import { DealsPage } from '@/components/pages/DealsPage';

export const metadata = { title: 'Deals · Allstate Fund Pros CRM' };
type Props = { searchParams: Promise<{ mode?: string; product?: string }> };

// /deals?product=MCA&mode=board is what the sidebar Spaces open.
export default async function Page({ searchParams }: Props) {
  const sp = await searchParams;
  const mode = sp.mode === 'board' || sp.mode === 'funnel' ? sp.mode : 'list';
  return <DealsPage key={(sp.mode || '') + '|' + (sp.product || '')} initialMode={mode} initialProduct={sp.product || ''} />;
}
