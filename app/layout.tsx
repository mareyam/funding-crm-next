import type { Metadata, Viewport } from 'next';
import './globals.css';
import './legacy.css';

const ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%231f4fd1'/%3E%3Ctext x='16' y='22' font-family='Arial' font-weight='700' font-size='16' fill='white' text-anchor='middle'%3EF%3C/text%3E%3C/svg%3E";

export const metadata: Metadata = {
  title: 'Allstate Fund Pros CRM',
  description: 'Broker CRM for business funding: leads, deals, lender matching, submissions, offers, commissions and reports.',
  icons: { icon: ICON },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // data-theme is set by the engine from the saved day/night choice, so React must not own it.
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* Same fonts as the original (Inter body, Inter Tight titles). */}
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Inter+Tight:wght@600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
