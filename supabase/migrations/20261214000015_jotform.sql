-- Funding CRM: Jotform submissions. Pulled with the Jotform API (owner presses Sync) or pushed by
-- Jotform's webhook. Owner-only: they hold applicants' personal details. SSNs are kept as last 4 only.
create table public.jotform_submissions (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  submission_id text not null,
  form_id      text not null,
  form_title   text not null default '',
  submitted_at timestamptz not null,
  business     text not null default '',
  contact_name text not null default '',
  email        text not null default '',
  phone        text not null default '',
  answers      jsonb not null default '[]',   -- [{label, type, value, files[]}]
  files        jsonb not null default '[]',   -- [{label, name, url}]
  status       text not null default 'new' check (status in ('new','processed','failed')),
  deal_id      uuid references public.deals(id) on delete set null,
  result       jsonb,
  via          text not null default 'sync' check (via in ('sync','webhook')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (workspace_id, submission_id)
);
create index jotform_submissions_ws_time on public.jotform_submissions(workspace_id, submitted_at desc);
create index jotform_submissions_deal on public.jotform_submissions(deal_id);
alter table public.jotform_submissions enable row level security;
create policy jotform_owner on public.jotform_submissions for all to authenticated
  using (private.is_owner(workspace_id)) with check (private.is_owner(workspace_id));
create trigger jotform_submissions_touch before update on public.jotform_submissions for each row execute function private.touch_updated_at();

-- webhook: Jotform calls our server with no user session. The server checks the webhook secret,
-- fetches the submission from the Jotform API itself, then saves it through this function.
create table private.app_secrets (name text primary key, value text not null);
create or replace function public.jotform_ingest(p_secret text, p_row jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare ws uuid;
begin
  if p_secret is null or not exists (select 1 from private.app_secrets where name = 'jotform_webhook' and value = p_secret) then
    raise exception 'not allowed';
  end if;
  select id into ws from public.workspaces order by created_at limit 1;
  insert into public.jotform_submissions(workspace_id, submission_id, form_id, form_title, submitted_at, business, contact_name, email, phone, answers, files, via)
  values (ws, p_row->>'submission_id', p_row->>'form_id', coalesce(p_row->>'form_title',''), (p_row->>'submitted_at')::timestamptz,
          coalesce(p_row->>'business',''), coalesce(p_row->>'contact_name',''), coalesce(p_row->>'email',''), coalesce(p_row->>'phone',''),
          coalesce(p_row->'answers','[]'), coalesce(p_row->'files','[]'), 'webhook')
  on conflict (workspace_id, submission_id) do update set answers = excluded.answers, files = excluded.files, updated_at = now();
end $$;
revoke all on function public.jotform_ingest(text, jsonb) from public;
grant execute on function public.jotform_ingest(text, jsonb) to anon, authenticated;

-- live updates on the Jotform page
alter publication supabase_realtime add table public.jotform_submissions;

-- statuses for automatic processing
alter table public.jotform_submissions drop constraint jotform_submissions_status_check;
alter table public.jotform_submissions add constraint jotform_submissions_status_check check (status in ('new','processing','processed','failed','skipped'));
