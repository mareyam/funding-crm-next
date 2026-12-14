-- Funding CRM: only confirmed accounts get a role.
-- Before: the sign-up trigger granted owner / invite membership on INSERT, i.e. before the email
-- was confirmed. Now INSERT only creates the profile; membership is granted once the email is
-- confirmed (or immediately for accounts that arrive confirmed, e.g. Google sign-in).

create or replace function private.grant_membership(u auth.users) returns void
language plpgsql security definer set search_path = '' as $$
declare inv record; ws uuid; nm text;
begin
  if exists (select 1 from public.members where user_id = u.id) then return; end if;
  nm := coalesce(nullif(trim(u.raw_user_meta_data->>'full_name'), ''),
                 nullif(trim(u.raw_user_meta_data->>'name'), ''), split_part(u.email, '@', 1));

  -- serialize so two first sign-ups cannot both become owner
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
  end if;
end $$;

create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare nm text;
begin
  nm := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
                 nullif(trim(new.raw_user_meta_data->>'name'), ''), split_part(new.email, '@', 1));
  insert into public.profiles(id, email, full_name) values (new.id, new.email, nm)
  on conflict (id) do nothing;
  if new.email_confirmed_at is not null then perform private.grant_membership(new); end if;
  return new;
end $$;

create or replace function private.handle_user_confirmed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.email_confirmed_at is not null and old.email_confirmed_at is null then
    perform private.grant_membership(new);
  end if;
  return new;
end $$;

create trigger on_auth_user_confirmed after update of email_confirmed_at on auth.users
  for each row execute function private.handle_user_confirmed();
