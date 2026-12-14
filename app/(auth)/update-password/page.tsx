'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { AuthFrame, Field, Notice, Submit, friendly, type Msg } from '@/components/auth/AuthCard';

// Reached from the reset email (the link signs you in first) or while signed in.
export default function UpdatePasswordPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get('password'));
    if (password !== String(f.get('password2'))) { setMsg({ kind: 'err', text: 'The two passwords do not match.' }); return; }
    setBusy(true); setMsg(null);
    const { error } = await createClient().auth.updateUser({ password });
    setBusy(false);
    if (error) { setMsg({ kind: 'err', text: friendly(error.message) }); return; }
    setMsg({ kind: 'ok', text: 'Password changed. Taking you to the CRM…' });
    setTimeout(() => { window.location.replace('/'); }, 1200);
  }

  return (
    <AuthFrame title="Choose a new password" sub="Use at least 8 characters.">
      <form onSubmit={onSubmit}>
        <Field label="New password" name="password" type="password" autoComplete="new-password" minLength={8} />
        <Field label="Confirm new password" name="password2" type="password" autoComplete="new-password" minLength={8} />
        <Submit busy={busy}>Save password</Submit>
        <Notice msg={msg} />
      </form>
    </AuthFrame>
  );
}
