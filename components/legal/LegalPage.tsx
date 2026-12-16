import Link from 'next/link';
import type { ReactNode } from 'react';

// Shared frame for the public Privacy Policy and Terms pages (no login needed).
export const COMPANY = 'Allstate Fund Pros';
export const CONTACT = process.env.NEXT_PUBLIC_CONTACT_EMAIL || '';
export const UPDATED = 'December 14, 2026';

export function Contact() {
  return CONTACT
    ? <a href={`mailto:${CONTACT}`}>{CONTACT}</a>
    : <span>your {COMPANY} representative</span>;
}

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main style={{ maxWidth: 760, margin: '0 auto', padding: '40px 20px 60px', lineHeight: 1.6 }}>
      <div className="brand" style={{ marginBottom: 24 }}><div className="logo">F</div><span>Allstate Fund Pros CRM</span></div>
      <h1 style={{ margin: '0 0 4px' }}>{title}</h1>
      <p className="t2" style={{ margin: '0 0 24px' }}>Last updated {UPDATED}</p>
      <div className="card legal" style={{ padding: '8px 24px 24px' }}>{children}</div>
      <p className="t2" style={{ marginTop: 18 }}>
        <Link href="/privacy">Privacy Policy</Link> · <Link href="/terms">Terms of Service</Link> · <Link href="/login">Log in</Link>
      </p>
    </main>
  );
}
