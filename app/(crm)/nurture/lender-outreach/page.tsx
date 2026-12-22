import { Suspense } from 'react';
import { LenderOutreachPage } from '@/components/pages/LenderOutreachPage';

export const metadata = { title: 'New Lender Outreach · Nurture Sequence · Allstate Fund Pros CRM' };
export default function Page() {
  return <Suspense><LenderOutreachPage /></Suspense>;
}
