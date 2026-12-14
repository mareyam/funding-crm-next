-- Funding CRM: business tables. Mirrors the original app's data (S.deals, S.lenders, ...).
-- Every table carries workspace_id, created_at, updated_at. Legacy ids are kept in `code`
-- (e.g. deal 'D-1001', lead 'L-2101', lender 'LN...') so imports and links stay stable.

-- ---------- configuration ----------
create table public.pipeline_stages (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  key        text not null check (key ~ '^[A-Z]{2,6}$'),          -- NEW, CON, APP, DOC, RDY, SUB, REV, OFR, ACC, FND, DEC, WDR
  name       text not null,
  kind       text not null check (kind in ('open','won','lost')),
  probability numeric(4,3) not null check (probability between 0 and 1),
  position   integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, key)
);

create table public.products (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name       text not null check (length(trim(name)) between 1 and 60),
  required_docs text[] not null default '{}',   -- keys from the document list (app, bs1, ... ar)
  is_custom  boolean not null default false,    -- original "extraProducts"
  position   integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, name)
);

create table public.workflows (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  key        text not null,                     -- assign, speed, docrem, ready, lfollow, offer, renew, stall
  active     boolean not null default true,
  run_count  integer not null default 0 check (run_count >= 0),
  last_run_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, key)
);

create table public.eligibility_rules (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  code       text,
  enabled    boolean not null default true,
  name       text not null,
  product    text not null default 'All products',
  field      text not null,
  op         text not null,
  value      text not null default '',
  outcome    text not null,                     -- original "then"
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.integrations (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  key        text not null,
  connected  boolean not null default false,
  config     jsonb not null default '{}',       -- non-secret settings only; secrets live in server env
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, key)
);

create table public.webhooks (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  url        text not null check (url ~* '^https://'),
  events     text[] not null default '{deal.funded}',
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.phone_numbers (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  number     text not null,
  label      text not null default '',
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- lenders ----------
create table public.lenders (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  code       text,
  name       text not null check (length(trim(name)) between 1 and 160),
  contact    text not null default '',
  email      text not null default '',
  phone      text not null default '',
  portal     text not null default '',
  products   text[] not null default '{}',
  min_amount numeric(14,2) check (min_amount >= 0),
  max_amount numeric(14,2) check (max_amount >= 0),
  min_revenue numeric(14,2) check (min_revenue >= 0),
  min_fico   integer check (min_fico between 300 and 900),
  min_tib    integer check (min_tib >= 0),          -- months in business
  min_positions integer check (min_positions >= 0),
  max_positions integer check (max_positions >= 0),
  max_nsf    integer check (max_nsf >= 0),
  min_adb    numeric(14,2) check (min_adb >= 0),
  min_deposits integer check (min_deposits >= 0),
  excluded_industries text[] not null default '{}',
  excluded_states     text[] not null default '{}',
  restricted text not null default '',
  tiers      text[] not null default '{}',
  points     numeric(6,2) check (points between 0 and 100),
  funding_days integer check (funding_days >= 0),
  stage      integer,                               -- relationship stage in the network view
  active     boolean not null default true,
  inactive_reason text not null default '',
  notes      text not null default '',
  sheet_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (max_amount is null or min_amount is null or max_amount >= min_amount),
  unique (workspace_id, code)
);

create table public.lender_guideline_changes (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lender_id  uuid not null references public.lenders(id) on delete cascade,
  changed_by uuid references public.members(id) on delete set null,
  changes    jsonb not null default '[]',
  created_at timestamptz not null default now()
);

-- ---------- merchants (the businesses) ----------
create table public.merchants (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  business   text not null check (length(trim(business)) between 1 and 200),
  industry   text not null default '',
  city       text not null default '',
  state      text not null default '' check (state = '' or state ~ '^[A-Z]{2}$'),
  contact_name  text not null default '',
  contact_title text not null default '',
  phone      text not null default '',
  email      text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- leads ----------
create table public.leads (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  code       text not null,                          -- L-2101
  merchant_id uuid references public.merchants(id) on delete set null,
  name       text not null default '',
  business   text not null check (length(trim(business)) between 1 and 200),
  phone      text not null default '',
  email      text not null default '',
  city       text not null default '',
  state      text not null default '' check (state = '' or state ~ '^[A-Z]{2}$'),
  industry   text not null default '',
  product    text,
  amount     numeric(14,2) not null default 0 check (amount >= 0),
  use_of_funds text not null default '',
  source     text not null default '',
  status     text not null default 'New' check (status in ('New','Contacted','Qualified','Unqualified','Converted')),
  owner_id   uuid references public.members(id) on delete set null,
  converted_deal_id uuid,
  notes      text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, code)
);

-- ---------- deals ----------
create table public.deals (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  code       text not null,                          -- D-1001
  merchant_id uuid references public.merchants(id) on delete set null,
  lead_id    uuid references public.leads(id) on delete set null,
  business   text not null check (length(trim(business)) between 1 and 200),
  industry   text not null default '',
  product    text not null default 'MCA',
  amount     numeric(14,2) not null default 0 check (amount >= 0),
  use_of_funds text not null default '',
  city       text not null default '',
  state      text not null default '' check (state = '' or state ~ '^[A-Z]{2}$'),
  source     text not null default '',
  source_raw text not null default '',
  external_ref text not null default '',             -- original "ref", e.g. AFP-0852
  stage      text not null default 'NEW',
  owner_id   uuid references public.members(id) on delete set null,
  agent_name text not null default '',
  -- contact (original d.contact)
  contact_name  text not null default '',
  contact_title text not null default '',
  contact_phone text not null default '',
  contact_email text not null default '',
  -- money details (original d.fin)
  monthly_revenue  numeric(14,2) check (monthly_revenue >= 0),
  avg_daily_balance numeric(14,2),
  monthly_deposits integer check (monthly_deposits >= 0),
  nsf_count        integer check (nsf_count >= 0),
  fico             integer check (fico between 300 and 900),
  tib_months       integer check (tib_months >= 0),
  positions        integer check (positions >= 0),
  financials_confirmed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, code),
  foreign key (workspace_id, stage) references public.pipeline_stages(workspace_id, key) on update cascade
);
alter table public.leads add constraint leads_converted_deal_fk
  foreign key (converted_deal_id) references public.deals(id) on delete set null;

-- lender submissions (original d.subs)
create table public.submissions (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  deal_id    uuid not null references public.deals(id) on delete cascade,
  lender_id  uuid not null references public.lenders(id) on delete restrict,
  code       text,
  status     text not null default 'Submitted' check (status in ('Submitted','In review','Approved','Declined')),
  note       text not null default '',
  sheet_row  integer,                                 -- row in the submission Google Sheet
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- offers (original d.offers)
create table public.offers (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  deal_id    uuid not null references public.deals(id) on delete cascade,
  lender_id  uuid not null references public.lenders(id) on delete restrict,
  code       text,
  amount     numeric(14,2) not null check (amount > 0),
  factor     numeric(6,3) check (factor > 0),
  term       integer check (term > 0),
  frequency  text check (frequency in ('Daily','Weekly','Bi-weekly','Monthly')),
  points     numeric(6,2) not null default 0 check (points between 0 and 100),
  status     text not null default 'Pending' check (status in ('Pending','Accepted','Declined')),
  offered_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- funding (original d.funding). commission = amount * points / 100, same as the original.
create table public.fundings (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  deal_id    uuid not null unique references public.deals(id) on delete cascade,
  lender_id  uuid references public.lenders(id) on delete set null,
  offer_id   uuid references public.offers(id) on delete set null,
  amount     numeric(14,2) not null check (amount > 0),
  points     numeric(6,2) not null default 0 check (points between 0 and 100),
  commission numeric(14,2) generated always as (round(amount * points / 100)) stored,
  funded_at  timestamptz not null default now(),
  commission_paid boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- documents per deal (original d.docs flags + d.files names). File bytes go in Storage.
create table public.documents (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  deal_id    uuid not null references public.deals(id) on delete cascade,
  doc_key    text not null check (doc_key in ('app','bs1','bs2','bs3','dl','vc','eq','tax','pl','ds','ar')),
  received   boolean not null default false,
  file_name  text,
  storage_path text,                                  -- deal-documents/<workspace>/<deal>/<file>
  mime_type  text,
  size_bytes bigint check (size_bytes >= 0),
  extracted  jsonb,                                   -- fields read from the PDF
  uploaded_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (deal_id, doc_key)
);

-- activity history (original d.act)
create table public.activities (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  deal_id    uuid references public.deals(id) on delete cascade,
  lead_id    uuid references public.leads(id) on delete cascade,
  kind       text not null default 'Note',             -- System, Note, Stage, Funded, Offer, Submission, Email, Call, ...
  body       text not null default '',
  actor_id   uuid references public.members(id) on delete set null,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (deal_id is not null or lead_id is not null)
);

-- ---------- work ----------
create table public.tasks (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title      text not null check (length(trim(title)) between 1 and 300),
  deal_id    uuid references public.deals(id) on delete cascade,
  lead_id    uuid references public.leads(id) on delete cascade,
  due_date   date,
  owner_id   uuid references public.members(id) on delete set null,
  done       boolean not null default false,
  done_at    timestamptz,
  created_by_workflow text,                            -- original "auto"
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Calendar events. The original calendar shows tasks by due date; this table adds real
-- events (meetings, callbacks) and the view below merges both.
create table public.calendar_events (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  title      text not null,
  starts_at  timestamptz not null,
  ends_at    timestamptz,
  all_day    boolean not null default false,
  deal_id    uuid references public.deals(id) on delete cascade,
  lead_id    uuid references public.leads(id) on delete cascade,
  owner_id   uuid references public.members(id) on delete set null,
  notes      text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at)
);

-- other contacts: referral partners, attorneys, ... (original S.contacts)
create table public.contacts (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind       text not null default 'Other',
  name       text not null check (length(trim(name)) between 1 and 160),
  company    text not null default '',
  phone      text not null default '',
  email      text not null default '',
  notes      text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- intake inbox (original S.intake) and, later, Gmail messages
create table public.intake_items (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  from_name  text not null default '',
  from_email text not null default '',
  subject    text not null default '',
  kind       text not null default 'Documents',
  body       text not null default '',
  file_names text[] not null default '{}',
  deal_id    uuid references public.deals(id) on delete set null,
  doc_key    text,
  status     text not null default 'Needs association',
  gmail_message_id text,
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, gmail_message_id)
);

create table public.calls (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  lead_id    uuid references public.leads(id) on delete set null,
  deal_id    uuid references public.deals(id) on delete set null,
  name       text not null default '',
  business   text not null default '',
  phone      text not null default '',
  outcome    text not null default '',
  disposition text not null default '',
  duration_sec integer not null default 0 check (duration_sec >= 0),
  notes      text not null default '',
  caller_id  text not null default '',
  by_member  uuid references public.members(id) on delete set null,
  called_at  timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table public.conversations (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  deal_id    uuid references public.deals(id) on delete cascade,
  lead_id    uuid references public.leads(id) on delete cascade,
  name       text not null default '',
  phone      text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.messages (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  direction  text not null check (direction in ('in','out')),
  channel    text not null default 'SMS',
  body       text not null default '',
  sent_at    timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table public.do_not_call (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  phone      text not null,                      -- normalised digits
  created_at timestamptz not null default now(),
  primary key (workspace_id, phone)
);

-- ---------- marketing ----------
create table public.campaigns (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name       text not null,
  channel    text not null default '',
  status     text not null default 'Draft',
  details    jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.ads (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  platform   text not null,
  name       text not null,
  source     text not null default '',
  spend      numeric(14,2) not null default 0 check (spend >= 0),
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- automation, audit, notifications, imports ----------
create table public.automation_runs (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  workflow_key text not null,
  target     text not null default '',
  status     text not null check (status in ('Success','Failed','Skipped')),
  detail     text not null default '',
  context    jsonb not null default '{}',
  retried_at timestamptz,
  ran_at     timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table public.audit_log (
  id           bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  actor_id   uuid references public.members(id) on delete set null,
  action     text not null,
  entity     text,
  entity_id  uuid,
  occurred_at timestamptz not null default now()
);

create table public.notifications (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  title      text not null,
  body       text not null default '',
  link       text not null default '',
  read_at    timestamptz,
  created_at timestamptz not null default now()
);

-- Google Sheets import ledger: stops the same sheet row being imported twice.
create table public.sheet_imports (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  spreadsheet_id text not null,
  sheet_name text not null default '',
  row_key    text not null,                      -- e.g. deal ref AFP-0852 or row number
  entity     text not null,
  entity_id  uuid,
  status     text not null default 'imported' check (status in ('imported','updated','error','skipped')),
  error      text,
  imported_at timestamptz not null default now(),
  unique (workspace_id, spreadsheet_id, sheet_name, row_key)
);

-- ---------- indexes ----------
create index lenders_ws_idx        on public.lenders(workspace_id) where active;
create index merchants_ws_idx      on public.merchants(workspace_id, lower(business));
create index leads_ws_status_idx   on public.leads(workspace_id, status);
create index leads_owner_idx       on public.leads(owner_id);
create index leads_merchant_idx    on public.leads(merchant_id);
create index deals_ws_stage_idx    on public.deals(workspace_id, stage);
create index deals_owner_idx       on public.deals(owner_id);
create index deals_merchant_idx    on public.deals(merchant_id);
create index deals_product_idx     on public.deals(workspace_id, product);
create index deals_updated_idx     on public.deals(workspace_id, updated_at desc);
create index submissions_deal_idx  on public.submissions(deal_id);
create index submissions_lender_idx on public.submissions(lender_id);
create index offers_deal_idx       on public.offers(deal_id);
create index offers_lender_idx     on public.offers(lender_id);
create index fundings_ws_date_idx  on public.fundings(workspace_id, funded_at desc);
create index fundings_lender_idx   on public.fundings(lender_id);
create index documents_deal_idx    on public.documents(deal_id);
create index activities_deal_idx   on public.activities(deal_id, occurred_at desc);
create index activities_lead_idx   on public.activities(lead_id, occurred_at desc);
create index tasks_owner_due_idx   on public.tasks(owner_id, due_date) where not done;
create index tasks_deal_idx        on public.tasks(deal_id);
create index tasks_lead_idx        on public.tasks(lead_id);
create index calendar_ws_start_idx on public.calendar_events(workspace_id, starts_at);
create index contacts_ws_idx       on public.contacts(workspace_id);
create index intake_ws_status_idx  on public.intake_items(workspace_id, status, received_at desc);
create index intake_deal_idx       on public.intake_items(deal_id);
create index calls_ws_time_idx     on public.calls(workspace_id, called_at desc);
create index calls_lead_idx        on public.calls(lead_id);
create index calls_deal_idx        on public.calls(deal_id);
create index conversations_deal_idx on public.conversations(deal_id);
create index messages_conv_idx     on public.messages(conversation_id, sent_at);
create index runs_ws_time_idx      on public.automation_runs(workspace_id, ran_at desc);
create index audit_ws_time_idx     on public.audit_log(workspace_id, occurred_at desc);
create index notifications_user_idx on public.notifications(user_id, read_at, created_at desc);
create index guideline_lender_idx  on public.lender_guideline_changes(lender_id);

-- ---------- updated_at triggers ----------
do $$ declare t text; begin
  foreach t in array array['pipeline_stages','products','workflows','eligibility_rules','integrations','webhooks',
    'phone_numbers','lenders','merchants','leads','deals','submissions','offers','fundings','documents','tasks',
    'calendar_events','contacts','intake_items','conversations','campaigns','ads'] loop
    execute format('create trigger %I before update on public.%I for each row execute function private.touch_updated_at()', t||'_touch', t);
  end loop;
end $$;

-- ---------- calendar view: tasks by due date + real events (respects RLS of both) ----------
create view public.calendar_items with (security_invoker = true) as
  select t.id, t.workspace_id, 'task'::text as kind, t.title, t.due_date::timestamptz as starts_at,
         null::timestamptz as ends_at, true as all_day, t.deal_id, t.lead_id, t.owner_id, t.done
    from public.tasks t where t.due_date is not null
  union all
  select e.id, e.workspace_id, 'event', e.title, e.starts_at, e.ends_at, e.all_day, e.deal_id, e.lead_id, e.owner_id, false
    from public.calendar_events e;

-- ---------- default pipeline for every new workspace (same 12 stages as the original) ----------
create or replace function private.seed_workspace() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.pipeline_stages(workspace_id, key, name, kind, probability, position) values
    (new.id,'NEW','New','open',.05,1),(new.id,'CON','Contacted','open',.10,2),
    (new.id,'APP','Application Received','open',.20,3),(new.id,'DOC','Documents Pending','open',.25,4),
    (new.id,'RDY','Ready for Matching','open',.35,5),(new.id,'SUB','Submitted','open',.45,6),
    (new.id,'REV','Lender Review','open',.50,7),(new.id,'OFR','Offers Received','open',.70,8),
    (new.id,'ACC','Offer Accepted','open',.90,9),(new.id,'FND','Funded','won',1,10),
    (new.id,'DEC','Declined','lost',0,11),(new.id,'WDR','Withdrawn','lost',0,12);
  insert into public.workflows(workspace_id, key)
    select new.id, k from unnest(array['assign','speed','docrem','ready','lfollow','offer','renew','stall']) k;
  insert into public.products(workspace_id, name, position, required_docs) values
    (new.id,'MCA',1,'{app,bs1,bs2,bs3,dl,vc}'),
    (new.id,'Line of Credit',2,'{app,bs1,bs2,bs3,dl,vc,tax}'),
    (new.id,'Term Loan',3,'{app,bs1,bs2,bs3,dl,vc,tax}'),
    (new.id,'Equipment Financing',4,'{app,bs1,bs2,bs3,dl,vc,eq}'),
    (new.id,'SBA Loan',5,'{app,bs1,bs2,bs3,dl,vc,tax,pl,ds}'),
    (new.id,'Invoice Factoring',6,'{app,bs1,bs2,bs3,dl,vc,ar}');
  return new;
end $$;
create trigger workspaces_seed after insert on public.workspaces
  for each row execute function private.seed_workspace();
