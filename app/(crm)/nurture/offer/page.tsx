import { Suspense } from 'react';
import { NurturePage } from '@/components/pages/NurturePage';

export const metadata = { title: 'Offer follow-up · Nurture Sequence · Funding CRM' };
export default function Page() {
  return <Suspense><NurturePage seq="offer" /></Suspense>;
}
