import { EmailWorkflowPage } from '@/components/pages/EmailWorkflowPage';

export const metadata = { title: 'Workflow · Nurture Sequence · Allstate Fund Pros CRM' };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <EmailWorkflowPage id={(await params).id} />;
}
