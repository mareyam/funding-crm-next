-- Funding CRM: Claude's suggestions from Gmail, waiting for a person to approve or dismiss them.
-- Nothing changes in the CRM until someone approves; the change itself then goes in the audit log.
create table public.email_suggestions (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  source_code  text not null,                         -- activity or intake row code the email came from
  gmail_message_id text,
  deal_id      uuid references public.deals(id) on delete cascade,
  lead_id      uuid references public.leads(id) on delete cascade,
  kind         text not null check (kind in ('new_lead','files','offer','stage','task','none')),
  summary      text not null default '',
  payload      jsonb not null default '{}'::jsonb,
  email_subject text not null default '',
  email_from   text not null default '',
  status       text not null default 'pending' check (status in ('pending','approved','dismissed','skipped')),
  decided_by   uuid references public.members(id) on delete set null,
  decided_at   timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index email_suggestions_ws_status_idx on public.email_suggestions(workspace_id, status);
create index email_suggestions_source_idx on public.email_suggestions(workspace_id, source_code);
create index email_suggestions_deal_idx on public.email_suggestions(deal_id);
create index email_suggestions_lead_idx on public.email_suggestions(lead_id);
create index email_suggestions_decided_by_idx on public.email_suggestions(decided_by);

alter table public.email_suggestions enable row level security;
-- owner sees everything; agents see suggestions on their own deals and leads
create policy sugg_read on public.email_suggestions for select to authenticated
  using (private.is_owner(workspace_id)
         or (deal_id is not null and private.can_see_deal(deal_id))
         or (lead_id is not null and private.can_see_lead(lead_id)));
create policy sugg_ins on public.email_suggestions for insert to authenticated with check (private.is_owner(workspace_id));
create policy sugg_upd on public.email_suggestions for update to authenticated
  using (private.is_owner(workspace_id) or (deal_id is not null and private.can_see_deal(deal_id)))
  with check (private.is_owner(workspace_id) or (deal_id is not null and private.can_see_deal(deal_id)));
create policy sugg_del on public.email_suggestions for delete to authenticated using (private.is_owner(workspace_id));
