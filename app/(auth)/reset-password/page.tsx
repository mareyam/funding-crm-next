'use client';
import { useState, type FormEvent } from 'react';
import { createClient } from '@/lib/supabase/client';
import { AuthFrame, Field, Link, Notice, Submit, friendly, type Msg } from '@/components/auth/AuthCard';

export default function ResetPasswordPage() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get('email')).trim();
    setBusy(true); setMsg(null);
    const { error } = await createClient().auth.resetPasswordForEmail(email, {
      redirectTo: `${location.origin}/auth/callback?next=/update-password`,
    });
    setBusy(false);
    // Same answer whether or not the account exists, so the form cannot be used to look up emails.
    setMsg(error && /rate|too many/i.test(error.message)
      ? { kind: 'err', text: friendly(error.message) }
      : { kind: 'ok', text: `If an account exists for ${email}, a reset link is on its way. Open it to choose a new password.` });
  }

  return (
    <AuthFrame title="Reset your password" sub="Enter your email and we will send you a link to choose a new password." foot={<Link href="/login">Back to log in</Link>}>
      <form onSubmit={onSubmit}>
        <Field label="Email" name="email" type="email" autoComplete="email" />
        <Submit busy={busy}>Send reset link</Submit>
        <Notice msg={msg} />
      </form>
    </AuthFrame>
  );
}
