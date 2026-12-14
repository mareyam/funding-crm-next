'use client';
import { Suspense, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { AuthFrame, Divider, Field, GoogleButton, Link, Notice, Submit, friendly, safeNext, type Msg } from '@/components/auth/AuthCard';

function LoginForm() {
  const router = useRouter();
  const sp = useSearchParams();
  const next = safeNext(sp.get('next'));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(
    sp.get('error') ? { kind: 'err', text: 'That link has expired or was already used. Log in, or ask for a new link.' }
    : sp.get('confirmed') ? { kind: 'ok', text: 'Email confirmed. You can log in now.' } : null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setMsg(null);
    const { error } = await createClient().auth.signInWithPassword({ email: String(f.get('email')).trim(), password: String(f.get('password')) });
    if (error) { setMsg({ kind: 'err', text: friendly(error.message) }); setBusy(false); return; }
    // full page load: nothing from a previous session stays in memory
    window.location.replace(next);
  }

  return (
    <AuthFrame title="Log in" sub="Welcome back. Log in to your brokerage workspace." foot={<>New here? <Link href="/signup">Create an account</Link></>}>
      <GoogleButton label="Continue with Google" next={next} />
      <Divider />
      <form onSubmit={onSubmit}>
        <Field label="Email" name="email" type="email" autoComplete="email" />
        <Field label="Password" name="password" type="password" autoComplete="current-password" />
        <div className="row" style={{ justifyContent: 'flex-end', marginBottom: 12 }}><Link className="t2" href="/reset-password">Forgot password?</Link></div>
        <Submit busy={busy}>Log in</Submit>
        <Notice msg={msg} />
      </form>
    </AuthFrame>
  );
}

export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>;
}
