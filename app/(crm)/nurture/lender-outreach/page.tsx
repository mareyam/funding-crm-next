import { Suspense } from 'react';
import { NurturePage } from '@/components/pages/NurturePage';

export const metadata = { title: 'New Lender Outreach · Nurture Sequence · Allstate Fund Pros CRM' };
export default function Page() {
  return <Suspense><NurturePage seq="lender_outreach" /></Suspense>;
}
