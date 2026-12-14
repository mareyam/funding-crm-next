-- Funding CRM: foundation. Workspaces, people, roles, shared helpers.
-- Roles: 'owner' manages everything; 'agent' sees only their own leads and deals (enforced by RLS).

create extension if not exists pgcrypto;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

-- updated_at on every write
create or replace function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

-- One brokerage = one workspace. Settings mirror the original app's S.settings.
create table public.workspaces (
  id            uuid primary key default gen_random_uuid(),
  name          text not null default 'Funding CRM' check (length(trim(name)) between 1 and 120),
  default_points numeric(6,2) not null default 5    check (default_points between 0 and 100),
  partner_split  numeric(5,2) not null default 30   check (partner_split between 0 and 100),
  clawback_days  integer      not null default 90   check (clawback_days between 0 and 3650),
  dial_settings  jsonb not null default '{"start":"09:00","end":"19:00","days":[1,2,3,4,5],"lines":1}',
  setup_flags    jsonb not null default '{}',
  product_settings jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Signed-in users (1:1 with auth.users)
create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  email      text not null,
  full_name  text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Team members. A member may exist before they sign up (user_id null), like the original team list.
create table public.members (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id      uuid references auth.users(id) on delete set null,
  role         text not null default 'agent' check (role in ('owner','agent')),
  name         text not null check (length(trim(name)) between 1 and 80),
  email        text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  color        text not null default '#2f6bff',
  active       boolean not null default true,
  legacy_key   text,                       -- original app team id, e.g. 'u1'
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, user_id),
  unique (workspace_id, legacy_key)
);
create index members_user_idx on public.members(user_id);

-- Invites: owner invites an agent by email; signing up with that email joins the workspace.
create table public.invites (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email        text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role         text not null default 'agent' check (role in ('owner','agent')),
  member_id    uuid references public.members(id) on delete cascade,
  invited_by   uuid references public.members(id) on delete set null,
  accepted_at  timestamptz,
  created_at   timestamptz not null default now(),
  unique (workspace_id, email)
);

-- ---------- helpers used by RLS (security definer avoids policy recursion) ----------
create or replace function private.my_member_id(ws uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select m.id from public.members m
  where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.active
$$;

create or replace function private.is_member(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m
    where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.active)
$$;

create or replace function private.is_owner(ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m
    where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.active and m.role = 'owner')
$$;

grant execute on function private.my_member_id(uuid), private.is_member(uuid), private.is_owner(uuid) to authenticated;

-- ---------- sign-up: profile, invite, or first-owner bootstrap ----------
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare inv record; ws uuid; mid uuid; nm text;
begin
  nm := coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(new.email, '@', 1));
  insert into public.profiles(id, email, full_name) values (new.id, new.email, nm);

  -- serialize bootstrap so two first sign-ups cannot both become owner
  perform pg_advisory_xact_lock(hashtext('funding_crm_bootstrap'));

  select * into inv from public.invites
   where lower(email) = lower(new.email) and accepted_at is null
   order by created_at limit 1;

  if found then
    if inv.member_id is not null then
      update public.members set user_id = new.id, email = new.email, role = inv.role
       where id = inv.member_id and user_id is null;
    else
      insert into public.members(workspace_id, user_id, role, name, email)
      values (inv.workspace_id, new.id, inv.role, nm, new.email);
    end if;
    update public.invites set accepted_at = now() where id = inv.id;
  elsif not exists (select 1 from public.workspaces) then
    insert into public.workspaces default values returning id into ws;
    insert into public.members(workspace_id, user_id, role, name, email, color, legacy_key)
    values (ws, new.id, 'owner', nm, new.email, '#2f6bff', 'u1') returning id into mid;
  end if;
  -- anyone else signs in but sees no workspace until an owner invites them
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

create trigger workspaces_touch before update on public.workspaces for each row execute function private.touch_updated_at();
create trigger profiles_touch   before update on public.profiles   for each row execute function private.touch_updated_at();
create trigger members_touch    before update on public.members    for each row execute function private.touch_updated_at();
