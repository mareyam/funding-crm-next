'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { AuthFrame, Divider, Field, GoogleButton, Link, Notice, Submit, friendly, type Msg } from '@/components/auth/AuthCard';

export default function SignupPage() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [sentTo, setSentTo] = useState('');

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get('password'));
    if (password !== String(f.get('password2'))) { setMsg({ kind: 'err', text: 'The two passwords do not match.' }); return; }
    const email = String(f.get('email')).trim();
    setBusy(true); setMsg(null);
    const { data, error } = await createClient().auth.signUp({
      email, password,
      options: { data: { full_name: String(f.get('name')).trim() }, emailRedirectTo: `${location.origin}/auth/callback?next=/` },
    });
    setBusy(false);
    if (error) { setMsg({ kind: 'err', text: friendly(error.message) }); return; }
    if (data.session) { window.location.replace('/'); return; }   // email confirmation turned off
    setSentTo(email);
  }

  if (sentTo) {
    return (
      <AuthFrame title="Check your email" sub={<>We sent a confirmation link to <b>{sentTo}</b>. Open it to finish creating your account.</>}
        foot={<Link href="/login">Back to log in</Link>}>
        <p className="t2" style={{ margin: 0 }}>No email after a few minutes? Check spam, or sign up again to resend.</p>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame
      title="Create your account"
      sub="The first person to sign up becomes the workspace owner. Agents join from an invite and see only their own leads and deals."
      foot={<>Already have an account? <Link href="/login">Log in</Link></>}
    >
      <GoogleButton label="Sign up with Google" />
      <Divider />
      <form onSubmit={onSubmit}>
        <Field label="Full name" name="name" autoComplete="name" />
        <Field label="Work email" name="email" type="email" autoComplete="email" />
        <Field label="Password" name="password" type="password" autoComplete="new-password" minLength={8} />
        <Field label="Confirm password" name="password2" type="password" autoComplete="new-password" minLength={8} />
        <Submit busy={busy}>Create account</Submit>
        <Notice msg={msg} />
      </form>
    </AuthFrame>
  );
}
