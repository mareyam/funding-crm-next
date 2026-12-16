import { Suspense } from 'react';
import { LenderFitPage } from '@/components/pages/LenderFitPage';

export const metadata = { title: 'Lender fit · Allstate Fund Pros CRM' };
export default function Page() {
  return <Suspense><LenderFitPage /></Suspense>;
}
