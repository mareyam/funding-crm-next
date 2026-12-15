-- Lender document requests ("stips"): a lender reply asking for statements, MTD, payoff, ID, voided check, tax returns,
-- or with deposit / NSF / position questions. Each one gets a task due today, in-app alerts, a 2-hour reminder,
-- and, when the documents are uploaded to the deal, a reply draft in the lender's Gmail thread (task closes).
create table if not exists public.stip_requests (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  deal_id       uuid not null references public.deals(id) on delete cascade,
  lender_id     uuid references public.lenders(id) on delete set null,
  task_id       uuid references public.tasks(id) on delete set null,
  items         text[] not null default '{}',
  question      text not null default '',
  gmail_message_id text not null,
  gmail_thread_id text,
  message_id_header text,
  from_addr     text not null default '',
  subject       text not null default '',
  asked_at      timestamptz not null,
  status        text not null default 'open' check (status in ('open','replied','closed')),
  reminded_at   timestamptz,
  draft_id      text,
  closed_at     timestamptz,
  created_at    timestamptz not null default now(),
  unique (workspace_id, gmail_message_id)
);
create index if not exists stip_requests_open_idx on public.stip_requests(workspace_id, status);
alter table public.stip_requests enable row level security;
drop policy if exists stip_read on public.stip_requests;
drop policy if exists stip_write on public.stip_requests;
create policy stip_read on public.stip_requests for select to authenticated using (private.can_read_deal(deal_id));
create policy stip_write on public.stip_requests for all to authenticated using (private.can_see_deal(deal_id)) with check (private.can_see_deal(deal_id));
select 'DONE stip_requests' as done;
