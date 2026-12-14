import { Suspense } from 'react';
import { GooglePage } from '@/components/pages/GooglePage';

export const metadata = { title: 'Google Sheets & Gmail · Funding CRM' };
export default function Page() {
  return <Suspense><GooglePage /></Suspense>;
}
