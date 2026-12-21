import { Suspense } from 'react';
import { DialerPage } from '@/components/pages/DialerPage';

export const metadata = { title: 'Dialer · Allstate Fund Pros CRM' };
export default function Page() {
  return <Suspense><DialerPage /></Suspense>;
}
