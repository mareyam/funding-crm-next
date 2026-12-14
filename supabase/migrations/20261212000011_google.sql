-- Google Sheets + Gmail (read only).
-- The refresh token is encrypted by the server (AES-256-GCM, key only in server env) before it is stored,
-- so the table alone is useless. Only the owner who connected can read or change their own row.

create table if not exists public.google_connections (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  google_email text not null default '',
  scopes text[] not null default '{}',
  refresh_token_enc text not null,
  gmail_last_sync_at timestamptz,
  gmail_result jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index if not exists google_connections_user_idx on public.google_connections(user_id);
create trigger google_connections_touch before update on public.google_connections
  for each row execute function private.touch_updated_at();
alter table public.google_connections enable row level security;
revoke all on public.google_connections from anon;
create policy gconn_own on public.google_connections for all to authenticated
  using (user_id = (select auth.uid()) and private.is_owner(workspace_id))
  with check (user_id = (select auth.uid()) and private.is_owner(workspace_id));

-- Which tab of which spreadsheet to import, as what, and how its columns map to CRM fields.
create table if not exists public.sheet_sources (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  spreadsheet_id text not null check (spreadsheet_id ~ '^[A-Za-z0-9_-]{20,}$'),
  spreadsheet_title text not null default '',
  sheet_name text not null,
  kind text not null check (kind in ('submissions','lenders')),
  header_row int not null default 1 check (header_row between 1 and 50),
  mapping jsonb not null default '{}',
  last_import_at timestamptz,
  last_result jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, spreadsheet_id, sheet_name)
);
create trigger sheet_sources_touch before update on public.sheet_sources
  for each row execute function private.touch_updated_at();
alter table public.sheet_sources enable row level security;
revoke all on public.sheet_sources from anon;
create policy ssrc_owner on public.sheet_sources for all to authenticated
  using (private.is_owner(workspace_id)) with check (private.is_owner(workspace_id));

-- remember each imported row's content, so re-imports skip unchanged rows and update changed ones
alter table public.sheet_imports add column if not exists row_hash text;
