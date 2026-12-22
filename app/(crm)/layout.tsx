import { redirect } from 'next/navigation';
import { CrmShell } from '@/components/shell/CrmShell';
import { createClient } from '@/lib/supabase/server';
import type { Session } from '@/components/auth/SessionProvider';
import { DEV_MEMBER, devNoAuth } from '@/lib/devNoAuth';

// Every CRM page shares the sidebar, top bar and phone menu, and needs a signed-in workspace member.
export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  if (devNoAuth()) { // TEMPORARY: login switched off locally; data stays in this browser
    const dev: Session = { userId: DEV_MEMBER, email: 'local@dev', memberId: DEV_MEMBER, workspaceId: DEV_MEMBER, name: 'Local (no login)', role: 'owner', access: 'global_admin', color: '#888', workspace: 'Allstate Fund Pros CRM' };
    return <CrmShell session={dev}>{children}</CrmShell>;
  }
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect('/auth/signout'); // clears a stale session, then shows login

  const { data: m } = await sb.from('members')
    .select('id, workspace_id, name, role, access, color, workspaces(name)' as 'id, workspace_id, name, role, color, workspaces(name)')
    .eq('user_id', user.id).eq('active', true).maybeSingle();
  if (!m) redirect('/no-access');

  const session: Session = {
    userId: user.id, email: user.email ?? '', memberId: m.id, workspaceId: m.workspace_id, name: m.name, role: m.role as Session['role'], access: (m as unknown as { access: Session['access'] }).access,
    color: m.color, workspace: (m.workspaces as { name: string } | null)?.name ?? 'Allstate Fund Pros CRM',
  };
  return <CrmShell session={session}>{children}</CrmShell>;
}
