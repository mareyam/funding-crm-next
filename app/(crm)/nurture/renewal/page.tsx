import { Suspense } from 'react';
import { NurturePage } from '@/components/pages/NurturePage';

export const metadata = { title: 'Renewal follow-up · Nurture Sequence · Allstate Fund Pros CRM' };
export default function Page() {
  return <Suspense><NurturePage seq="renewal" /></Suspense>;
}
