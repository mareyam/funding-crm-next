-- Resumable background jobs.
-- Every email / form a background job must handle is one row here. A job claims a few rows, works them,
-- and marks each one done the moment it finishes. If Vercel stops the job, the rows it held go back to
-- the queue after their lock runs out (10 minutes), so nothing is lost and nothing is done twice.
-- Failed rows are retried with growing waits (5 min, 15 min, 1 h, 4 h); after 5 tries they stay "failed".

create table if not exists public.job_items (
  id           bigserial primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  source       text not null,                       -- 'gmail', 'jotform' ('test' only in tests)
  item_id      text not null,                       -- Gmail message id, Jotform row id
  item_at      timestamptz not null default now(),  -- when the email / form arrived: oldest first
  status       text not null default 'pending' check (status in ('pending','working','done','failed')),
  attempts     int not null default 0,
  next_try_at  timestamptz not null default now(),
  locked_until timestamptz,
  last_error   text,
  runs         int not null default 0,              -- times it was finished: must stay 1
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  done_at      timestamptz,
  unique (workspace_id, source, item_id)
);
create index if not exists job_items_queue_idx on public.job_items(workspace_id, source, status, next_try_at);

alter table public.job_items enable row level security;
drop policy if exists job_items_read on public.job_items;
create policy job_items_read on public.job_items for select to authenticated using (private.is_member(workspace_id));

-- take up to p_n rows that are waiting (or whose job died), oldest first; safe when two jobs run at once
create or replace function public.job_claim(p_ws uuid, p_source text, p_n int, p_lock_secs int default 600)
returns setof public.job_items language plpgsql security definer set search_path = public as $$
begin
  -- a row whose job died 5 times is stopped for a person to look at
  update public.job_items set status = 'failed', locked_until = null, updated_at = now(),
         last_error = coalesce(last_error || ' | ', '') || 'Stopped 5 times while working on it'
   where workspace_id = p_ws and source = p_source and status = 'working' and locked_until < now() and attempts >= 5;
  return query
  update public.job_items j
     set status = 'working', attempts = j.attempts + 1, locked_until = now() + make_interval(secs => p_lock_secs), updated_at = now()
   where j.id in (
     select id from public.job_items
      where workspace_id = p_ws and source = p_source
        and ((status = 'pending' and next_try_at <= now()) or (status = 'working' and locked_until < now()))
      order by item_at, id
      limit greatest(p_n, 0)
      for update skip locked)
  returning j.*;
end $$;

-- finished: only a row this job still holds can be marked (a second copy cannot finish it again)
create or replace function public.job_done(p_id bigint)
returns boolean language sql security definer set search_path = public as $$
  with u as (
    update public.job_items set status = 'done', done_at = now(), runs = runs + 1, locked_until = null, last_error = null, updated_at = now()
     where id = p_id and status = 'working' returning 1)
  select exists (select 1 from u);
$$;

-- failed: try again later, or stop after 5 tries
create or replace function public.job_fail(p_id bigint, p_err text)
returns text language sql security definer set search_path = public as $$
  update public.job_items
     set status = case when attempts >= 5 then 'failed' else 'pending' end,
         next_try_at = now() + case attempts when 1 then interval '5 minutes' when 2 then interval '15 minutes' when 3 then interval '1 hour' else interval '4 hours' end,
         last_error = left(coalesce(p_err, 'error'), 500), locked_until = null, updated_at = now()
   where id = p_id and status = 'working'
  returning status;
$$;

-- claimed but not started (the job ran out of time): back in the queue, not counted as a try
create or replace function public.job_release(p_id bigint)
returns void language sql security definer set search_path = public as $$
  update public.job_items set status = 'pending', attempts = greatest(attempts - 1, 0), locked_until = null, updated_at = now()
   where id = p_id and status = 'working';
$$;

-- "Retry failed" button
create or replace function public.job_retry_failed(p_ws uuid, p_source text default null)
returns int language sql security definer set search_path = public as $$
  with u as (
    update public.job_items set status = 'pending', attempts = 0, next_try_at = now(), updated_at = now()
     where workspace_id = p_ws and status = 'failed' and (p_source is null or source = p_source) returning 1)
  select count(*)::int from u;
$$;

-- counts for the progress card
create or replace function public.job_counts(p_ws uuid)
returns table (source text, status text, n int, last_at timestamptz) language sql security definer set search_path = public as $$
  select source, status, count(*)::int, max(updated_at) from public.job_items
   where workspace_id = p_ws and source <> 'test' group by source, status;
$$;

revoke all on function public.job_claim(uuid, text, int, int), public.job_done(bigint), public.job_fail(bigint, text),
  public.job_release(bigint), public.job_retry_failed(uuid, text), public.job_counts(uuid) from public, anon, authenticated;
grant execute on function public.job_claim(uuid, text, int, int), public.job_done(bigint), public.job_fail(bigint, text),
  public.job_release(bigint), public.job_retry_failed(uuid, text), public.job_counts(uuid) to service_role;

-- Lender document replies: "drafting" marks a reply being written, so a stopped job never makes two drafts
alter table public.stip_requests drop constraint if exists stip_requests_status_check;
alter table public.stip_requests add constraint stip_requests_status_check check (status in ('open','drafting','replied','closed'));
alter table public.stip_requests add column if not exists drafting_at timestamptz;
