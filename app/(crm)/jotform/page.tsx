import { Suspense } from 'react';
import { JotformPage } from '@/components/pages/JotformPage';

export const metadata = { title: 'Jotform submissions · Allstate Fund Pros CRM' };
export default function Page() {
  return <Suspense><JotformPage /></Suspense>;
}
