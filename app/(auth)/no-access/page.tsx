import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { AuthFrame } from '@/components/auth/AuthCard';
import { SignOutButton } from '@/components/auth/SignOutButton';

// Signed in, but not part of any workspace (no invite yet).
export default async function NoAccessPage() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect('/auth/signout');
  const { data: member } = await sb.from('members').select('id').eq('user_id', user.id).eq('active', true).maybeSingle();
  if (member) redirect('/');
  return (
    <AuthFrame title="Waiting for an invite" sub={<>You are signed in as <b>{user.email}</b>, but this account is not part of a workspace yet.</>}>
      <p className="t2" style={{ marginTop: 0 }}>Ask the workspace owner to invite this email address. Once they do, log out and log back in.</p>
      <SignOutButton className="btn" style={{ width: '100%', justifyContent: 'center' }} />
    </AuthFrame>
  );
}
