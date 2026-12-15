-- Funding CRM: Nurture Sequence. Merchants who had a funding offer but did not finish get a 14-day,
-- 6-email follow-up through Gmail. Owner only. Nothing is sent until the owner approves the emails AND
-- switches sending on (nurture_settings.send_enabled).

-- one row per merchant (one email address), linked to the CRM deal when there is one
create table if not exists public.nurture_merchants (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  source_key    text not null,                       -- lower-case email address: one sequence per person
  deal_id       uuid references public.deals(id) on delete set null,
  business      text not null default '',
  contact_name  text not null default '',
  email         text not null default '',
  phone         text not null default '',
  lender        text not null default '',            -- previous lender (as written in the sheet)
  offer_amount  numeric(14,2),
  offer_date    date,
  offer_text    text not null default '',            -- the sheet's offer details, word for word
  sheet_notes   text not null default '',
  sheet_row     integer,
  excluded_reason text,                              -- set: never emailed (funded, opted out, bounced, ...)
  status        text not null default 'not_started' check (status in
                ('not_started','drafts_ready','active','replied','interested','negotiating','ready','follow_up',
                 'paused','no_response','completed','stopped','opted_out','excluded')),
  reply_category text,
  ai_summary    text not null default '',
  next_action   text not null default '',
  follow_up_at  timestamptz,
  last_contact_at timestamptz,
  last_reply_at timestamptz,
  started_at    timestamptz,
  extra         jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (workspace_id, source_key)
);
create index if not exists nurture_merchants_ws_status_idx on public.nurture_merchants(workspace_id, status);
create index if not exists nurture_merchants_deal_idx on public.nurture_merchants(deal_id);

-- the six emails of a sequence (step 1..6 = day 1, 3, 5, 7, 10, 14)
create table if not exists public.nurture_emails (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  merchant_id   uuid not null references public.nurture_merchants(id) on delete cascade,
  step          integer not null check (step between 1 and 6),
  day           integer not null,
  purpose       text not null default '',
  subject       text not null default '',
  body          text not null default '',
  status        text not null default 'draft' check (status in ('draft','approved','sending','sent','skipped','failed')),
  scheduled_for timestamptz,
  gmail_draft_id text,
  gmail_message_id text,
  gmail_thread_id text,
  sent_at       timestamptz,
  error         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (merchant_id, step)
);
create index if not exists nurture_emails_due_idx on public.nurture_emails(workspace_id, status, scheduled_for);
create unique index if not exists nurture_emails_msg_idx on public.nurture_emails(workspace_id, gmail_message_id) where gmail_message_id is not null;

-- every message in a nurture conversation (sent and received), each Gmail message once
create table if not exists public.nurture_events (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces(id) on delete cascade,
  merchant_id   uuid not null references public.nurture_merchants(id) on delete cascade,
  gmail_message_id text not null,
  gmail_thread_id text,
  direction     text not null check (direction in ('in','out')),
  from_addr     text not null default '',
  subject       text not null default '',
  body          text not null default '',
  category      text,
  summary       text not null default '',
  occurred_at   timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  unique (workspace_id, gmail_message_id)
);
create index if not exists nurture_events_merchant_idx on public.nurture_events(merchant_id, occurred_at);

-- per workspace: automatic sending on/off, and how far the reply check has read
create table if not exists public.nurture_settings (
  workspace_id  uuid primary key references public.workspaces(id) on delete cascade,
  send_enabled  boolean not null default false,
  replies_checked_at timestamptz,
  last_run_at   timestamptz,
  last_error    text,
  updated_at    timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['nurture_merchants','nurture_emails','nurture_events','nurture_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner', t);
    execute format('create policy %I on public.%I for all to authenticated using (private.is_owner(workspace_id)) with check (private.is_owner(workspace_id))', t || '_owner', t);
  end loop;
  foreach t in array array['nurture_merchants','nurture_emails','nurture_settings'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format('create trigger %I before update on public.%I for each row execute function private.touch_updated_at()', t || '_touch', t);
  end loop;
end $$;
