import { Suspense } from 'react';
import { NurturePage } from '@/components/pages/NurturePage';

export const metadata = { title: 'Get bank statements · Nurture Sequence · Allstate Fund Pros CRM' };
export default function Page() {
  return <Suspense><NurturePage seq="statements" /></Suspense>;
}
