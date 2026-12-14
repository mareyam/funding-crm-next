import { DealPage } from '@/components/pages/DealPage';

// Deal page in React (original dealView()); tab state is shared with the original code.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <DealPage id={decodeURIComponent(id)} />;
}
