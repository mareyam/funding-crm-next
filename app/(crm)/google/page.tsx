import { Suspense } from 'react';
import { GooglePage } from '@/components/pages/GooglePage';

export const metadata = { title: 'Google Sheets & Gmail · Allstate Fund Pros CRM' };
export default function Page() {
  return <Suspense><GooglePage /></Suspense>;
}
