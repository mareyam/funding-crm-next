-- Funding CRM: anyone with a confirmed account can join. Without an invite, a confirmed account
-- joins the workspace as an agent (agents see only their own leads and deals). The first account
-- still becomes the owner; invites still set the role they carry.
create or replace function private.grant_membership(u auth.users) returns void
language plpgsql security definer set search_path = '' as $$
declare inv record; ws uuid; nm text;
begin
  if exists (select 1 from public.members where user_id = u.id) then return; end if;
  nm := coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'), ''),
                 nullif(trim(u.raw_user_meta_data->>'name'), ''), split_part(u.email, '@', 1));
  perform pg_advisory_xact_lock(hashtext('funding_crm_bootstrap'));

  select * into inv from public.invites
   where lower(email) = lower(u.email) and accepted_at is null
   order by created_at limit 1;

  if found then
    if inv.member_id is not null then
      update public.members set user_id = u.id, email = u.email, role = inv.role
       where id = inv.member_id and user_id is null;
    else
      insert into public.members(workspace_id, user_id, role, name, email)
      values (inv.workspace_id, u.id, inv.role, nm, u.email);
    end if;
    update public.invites set accepted_at = now() where id = inv.id;
  elsif not exists (select 1 from public.workspaces) then
    insert into public.workspaces default values returning id into ws;
    insert into public.members(workspace_id, user_id, role, name, email, color, legacy_key)
    values (ws, u.id, 'owner', nm, u.email, '#2f6bff', 'u1');
  else
    select id into ws from public.workspaces order by created_at limit 1;
    insert into public.members(workspace_id, user_id, role, name, email)
    values (ws, u.id, 'agent', nm, u.email);
  end if;
end $$;

-- confirmed accounts that were left waiting join now
do $$ declare u auth.users; begin
  for u in select * from auth.users where email_confirmed_at is not null
            and id not in (select user_id from public.members where user_id is not null) loop
    perform private.grant_membership(u);
  end loop;
end $$;
