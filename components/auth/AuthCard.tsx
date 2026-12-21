'use client';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';

// Sign up / login / password screens in the CRM's own visual language
// (same brand mark, card, inputs and buttons from legacy.css), backed by Supabase Auth.

export function AuthFrame({ title, sub, children, foot }: { title: string; sub: ReactNode; children: ReactNode; foot?: ReactNode }) {
  // Follow the saved day/night choice from the CRM (stored with the CRM data in this browser).
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem('fundingcrm.v1') || 'null');
      const t = s?.settings?.theme;
      if (t) document.documentElement.dataset.theme = t;
    } catch { /* no saved theme */ }
  }, []);
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: '32px 16px' }}>
      <div style={{ width: '100%', maxWidth: 400 }}>
        <div className="brand" style={{ justifyContent: 'center', marginBottom: 18 }}>
          <div className="logo">F</div>
          <div><b>Allstate Fund Pros CRM</b><small>Broker pipeline</small></div>
        </div>
        <div className="card" style={{ padding: 24 }}>
          <h1 style={{ margin: '0 0 4px', fontSize: 22 }}>{title}</h1>
          <p className="t2" style={{ margin: '0 0 18px' }}>{sub}</p>
          {children}
        </div>
        {foot ? <p className="t2" style={{ textAlign: 'center', marginTop: 14 }}>{foot}</p> : null}
        <p className="t2" style={{ textAlign: 'center', marginTop: 8, fontSize: 12 }}><a href="/privacy">Privacy Policy</a> · <a href="/terms">Terms of Service</a></p>
      </div>
    </main>
  );
}

export function Field({ label, name, type = 'text', autoComplete, minLength, defaultValue }: { label: string; name: string; type?: string; autoComplete?: string; minLength?: number; defaultValue?: string }) {
  // Same field style as the CRM's own forms (the .fg rules used by New deal / New lead).
  return (
    <div className="fg" style={{ gridTemplateColumns: '1fr', marginBottom: 12 }}>
      <label>
        {label}
        <input name={name} type={type} autoComplete={autoComplete} required minLength={minLength} defaultValue={defaultValue} />
      </label>
    </div>
  );
}

export type Msg = { kind: 'ok' | 'err'; text: string } | null;

export function Notice({ msg }: { msg: Msg }) {
  if (!msg) return null;
  const ok = msg.kind === 'ok';
  return (
    <div role={ok ? 'status' : 'alert'} style={{ marginTop: 12, padding: '10px 12px', borderRadius: 8, fontSize: 14,
      background: ok ? 'var(--goodsoft, #e7f6ec)' : 'var(--badsoft, #fdecec)', color: ok ? 'var(--good, #1a7f37)' : 'var(--bad, #b42318)' }}>
      {msg.text}
    </div>
  );
}

export function Submit({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button className="btn pri" type="submit" disabled={busy} style={{ width: '100%', justifyContent: 'center', opacity: busy ? 0.7 : 1 }}>
      {busy ? 'Please wait…' : children}
    </button>
  );
}

// Plain-words versions of Supabase Auth errors.
export function friendly(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials')) return 'That email and password do not match an account.';
  if (m.includes('email not confirmed')) return 'Please confirm your email first. Check your inbox for the link we sent.';
  if (m.includes('user already registered')) return 'An account with this email already exists. Log in instead.';
  if (m.includes('password should be') || m.includes('weak')) return 'Choose a stronger password: at least 8 characters.';
  if (m.includes('rate limit') || m.includes('too many')) return 'Too many tries. Wait a minute and try again.';
  if (m.includes('same password') || m.includes('different from the old')) return 'Pick a password different from your current one.';
  return message;
}

// Google sign-in only works once the Google provider is turned on in Supabase. Check first, so the
// button never sends people to an error page.
export function GoogleButton({ label, next = '/' }: { label: string; next?: string }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true); setMsg(null);
    try {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY! } });
      const s = await res.json();
      if (!s?.external?.google) {
        setMsg({ kind: 'err', text: 'Google sign-in is not turned on yet. Use email and password for now; Google is added with the Google Sheets and Gmail step.' });
        setBusy(false); return;
      }
      const { error } = await createClient().auth.signInWithOAuth({
        provider: 'google',
        // always show Google's account picker, so the right allstatefundpros.com account can be chosen
        options: { redirectTo: `${location.origin}/auth/callback?next=${encodeURIComponent(next)}`, queryParams: { prompt: 'select_account' } },
      });
      if (error) { setMsg({ kind: 'err', text: friendly(error.message) }); setBusy(false); }
    } catch {
      setMsg({ kind: 'err', text: 'Could not reach the sign-in service. Check your connection and try again.' }); setBusy(false);
    }
  }
  return (
    <>
      <button type="button" className="btn" disabled={busy} onClick={go} style={{ width: '100%', justifyContent: 'center' }}>
        <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
        {label}
      </button>
      <Notice msg={msg} />
    </>
  );
}

export function Divider() {
  return <div className="t2" style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '14px 0' }}><span style={{ flex: 1, height: 1, background: 'var(--line)' }} />or<span style={{ flex: 1, height: 1, background: 'var(--line)' }} /></div>;
}

// Only allow redirects back into this app (never to another site).
export function safeNext(v: string | null | undefined): string {
  return v && v.startsWith('/') && !v.startsWith('//') ? v : '/';
}

export { Link };
