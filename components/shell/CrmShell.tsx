import { Suspense } from 'react';
import { DataBoot } from './DataBoot';
import { GmailAutoSync } from './GmailAutoSync';
import { LiveRefresh } from './LiveRefresh';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { MobileNav, Overlays } from './Overlays';
import { RouterBridge } from './RouterBridge';
import { FitScroll } from './FitScroll';
import { AnyStep } from './AnyStep';
import { AccessGate } from './AccessGate';
import { SessionProvider, type Session } from '@/components/auth/SessionProvider';

// The app frame: React sidebar, top bar and phone menu around the page area.
// Pages converted to React (Home, Leads, Deals, Contacts, Intake, Tasks, Calendar) render here as React.
// Other pages render through <EngineView>, the original view engine, until they are converted.
export function CrmShell({ children, session }: { children: React.ReactNode; session: Session }) {
  return (
    <SessionProvider value={session}>
      <div className="app">
        <Suspense fallback={<aside className="side" />}>
          <Sidebar />
        </Suspense>
        <div>
          <Topbar />
          <MobileNav />
          {children}
        </div>
      </div>
      <Overlays />
      <Suspense fallback={null}>
        <RouterBridge />
        <FitScroll />
        <AnyStep />
      </Suspense>
      <DataBoot />
      <GmailAutoSync />
      <LiveRefresh />
      <AccessGate />
    </SessionProvider>
  );
}
