-- Team names that came from the sheet (Patrick, Jean, Judy, Vanessa) have no email or login.
-- When a company Google account signs in for the first time and its first name matches exactly one
-- of those names, link the login to that existing person, so they land on their own deals instead of
-- a new empty account. Only accounts on the owner's email domain (e.g. @allstatefundpros.com) can be
-- linked this way; anyone else still joins as a new empty agent. Christine is notified either way.
create or replace function private.grant_membership(u auth.users) returns void
language plpgsql security definer set search_path = '' as $$
declare inv record; ws uuid; nm text; first text; dom text; hit uuid; hits int;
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
    return;
  end if;
  if not exists (select 1 from public.workspaces) then
    insert into public.workspaces default values returning id into ws;
    insert into public.members(workspace_id, user_id, role, name, email, color, legacy_key)
    values (ws, u.id, 'owner', nm, u.email, '#2f6bff', 'u1');
    return;
  end if;
  select id into ws from public.workspaces order by created_at limit 1;

  -- link to an existing team name on the company domain
  first := lower(split_part(coalesce(nullif(trim(u.raw_user_meta_data->>'given_name'), ''), nm), ' ', 1));
  dom := lower(split_part(u.email, '@', 2));
  if first <> '' and exists (select 1 from public.members o where o.workspace_id = ws and o.role = 'owner'
                              and lower(split_part(o.email, '@', 2)) = dom) then
    select count(*), min(m.id::text)::uuid into hits, hit from public.members m
     where m.workspace_id = ws and m.user_id is null and m.active and m.role <> 'owner'
       and lower(split_part(trim(m.name), ' ', 1)) = first;
    if hits = 1 then
      update public.members set user_id = u.id, email = u.email where id = hit and user_id is null;
      return;
    end if;
  end if;

  insert into public.members(workspace_id, user_id, role, name, email)
  values (ws, u.id, 'agent', nm, u.email);
end $$;

-- the alert now also says how many deals the person already has
create or replace function private.notify_new_member() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if new.user_id is null or new.role = 'owner' then return new; end if;
  if tg_op = 'UPDATE' and old.user_id is not null then return new; end if;
  select count(*) into n from public.deals d where d.owner_id = new.id;
  insert into public.notifications(workspace_id, user_id, title, body, link)
  select new.workspace_id, o.user_id,
         'New person joined: ' || coalesce(nullif(new.name, ''), new.email),
         coalesce(new.email, '') || ' joined as ' || new.role ||
           case when tg_op = 'UPDATE' then ' and was linked to the existing team member "' || new.name || '" (' || n || ' deals).'
                else ' with no deals yet.' end ||
           ' They only see their own deals. Remove them in Settings → Team if you do not know them.',
         '/settings'
    from public.members o
   where o.workspace_id = new.workspace_id and o.role = 'owner' and o.active and o.user_id is not null;
  return new;
end $$;
