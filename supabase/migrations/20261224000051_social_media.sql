-- Social media page (user, 12/24): connected accounts, posts, and one row per post and account.
-- Adds 3 tables, a private storage folder and a timer. Nothing existing is changed or deleted. Safe to run twice. Posts nothing by itself.
-- Browsers cannot read these tables: tokens are in them, so only the server (service_role) can.
begin;

create table if not exists public.social_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  network text not null check (network in ('facebook','instagram','tiktok','linkedin','threads','x')),
  external_id text not null,
  name text not null default '',
  handle text not null default '',
  avatar_url text not null default '',
  access_token_enc text,                  -- AES-256-GCM, key only on the server (same as google_connections)
  refresh_token_enc text,
  expires_at timestamptz,                 -- null = does not expire
  refreshing_at timestamptz,              -- one refresh at a time: some networks give a new refresh token each time
  status text not null default 'connected' check (status in ('connected','expired','disconnected')),
  error text not null default '',
  last_sync_at timestamptz,
  connected_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, network, external_id)
);

create table if not exists public.social_posts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  caption text not null default '',
  captions jsonb not null default '{}',   -- a different text for one network: {"x": "..."}
  media jsonb not null default '[]',      -- [{path, type: image|video, mime, size, width, height, duration}]
  options jsonb not null default '{}',    -- TikTok's own choices, per account
  status text not null default 'draft' check (status in ('draft','scheduled','publishing','done','failed','deleted')),
  scheduled_at timestamptz,
  created_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'scheduled' or scheduled_at is not null)
);
create index if not exists social_posts_ws_idx on public.social_posts(workspace_id, created_at desc);
create index if not exists social_posts_due_idx on public.social_posts(scheduled_at) where status = 'scheduled';

-- post_id null = a post made on the network itself, read in from the account
create table if not exists public.social_targets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  post_id uuid references public.social_posts(id) on delete cascade,
  account_id uuid not null references public.social_accounts(id) on delete cascade,
  status text not null default 'waiting' check (status in ('waiting','publishing','published','failed','unsure')),
  state jsonb not null default '{}',      -- where publishing is, so it can go on later without posting twice
  claimed_at timestamptz,
  external_id text,
  permalink text not null default '',
  error text not null default '',
  caption text not null default '',
  thumb_url text not null default '',
  kind text not null default '',
  published_at timestamptz,
  likes integer, comments integer, shares integer, views integer,   -- null = the network does not tell us
  stats_at timestamptz,
  created_at timestamptz not null default now(),
  unique (account_id, external_id),
  unique (post_id, account_id)
);
create index if not exists social_targets_ws_idx on public.social_targets(workspace_id, published_at desc);

do $$ declare t text; begin
  foreach t in array array['social_accounts','social_posts','social_targets'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- Pictures and videos. Private: networks get a link that stops working after a day.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('social-media', 'social-media', false, 52428800, array['image/jpeg','video/mp4','video/quicktime'])
on conflict (id) do nothing;

commit;

-- Every 5 minutes: posts that are due, and videos a network is still preparing.
select cron.schedule('crm-social-posts', '*/5 * * * *',
  $$select net.http_get(url := 'https://funding-crm-next.vercel.app/api/cron/social', timeout_milliseconds := 300000)$$);
notify pgrst, 'reload schema';
select 'DONE social media' as done;
