-- Funding CRM: columns the app needs to load and save its data losslessly.
-- `code`  = the app's own id (D-1001, L-2101, LNxxxx, t-..., ...), unique per workspace.
-- `extra` = any field of the app record that has no column of its own, so nothing is lost.

do $$ declare t text; begin
  foreach t in array array['members','pipeline_stages','workflows','eligibility_rules','webhooks','phone_numbers','lenders',
    'lender_guideline_changes','leads','deals','submissions','offers','fundings','documents','activities','tasks',
    'contacts','intake_items','calls','conversations','campaigns','ads','automation_runs','audit_log'] loop
    execute format('alter table public.%I add column if not exists code text', t);
    execute format('alter table public.%I add column if not exists extra jsonb not null default ''{}''', t);
  end loop;
end $$;

-- one row per app id
create unique index if not exists rules_code_uq      on public.eligibility_rules(workspace_id, code);
create unique index if not exists webhooks_code_uq   on public.webhooks(workspace_id, code);
create unique index if not exists numbers_code_uq    on public.phone_numbers(workspace_id, code);
create unique index if not exists glog_code_uq       on public.lender_guideline_changes(workspace_id, code);
create unique index if not exists subs_code_uq       on public.submissions(workspace_id, code);
create unique index if not exists offers_code_uq     on public.offers(workspace_id, code);
create unique index if not exists activities_code_uq on public.activities(workspace_id, code);
create unique index if not exists tasks_code_uq      on public.tasks(workspace_id, code);
create unique index if not exists contacts_code_uq   on public.contacts(workspace_id, code);
create unique index if not exists intake_code_uq     on public.intake_items(workspace_id, code);
create unique index if not exists calls_code_uq      on public.calls(workspace_id, code);
create unique index if not exists convos_code_uq     on public.conversations(workspace_id, code);
create unique index if not exists campaigns_code_uq  on public.campaigns(workspace_id, code);
create unique index if not exists ads_code_uq        on public.ads(workspace_id, code);
create unique index if not exists runs_code_uq       on public.automation_runs(workspace_id, code);
create unique index if not exists audit_code_uq      on public.audit_log(workspace_id, code);

-- workspace-level leftovers (voicemails, read notifications, custom product documents, import list, ...)
alter table public.workspaces add column if not exists legacy_state jsonb not null default '{}';
alter table public.workspaces add column if not exists initialized_at timestamptz;

-- loosen rules that real data does not meet (0 = "not known" in the app)
alter table public.lenders drop constraint if exists lenders_min_fico_check;
alter table public.lenders add  constraint lenders_min_fico_check check (min_fico between 0 and 900);
alter table public.deals   drop constraint if exists deals_fico_check;
alter table public.deals   add  constraint deals_fico_check check (fico between 0 and 900);
alter table public.offers  drop constraint if exists offers_amount_check;
alter table public.offers  add  constraint offers_amount_check check (amount >= 0);
alter table public.fundings drop constraint if exists fundings_amount_check;
alter table public.fundings add  constraint fundings_amount_check check (amount >= 0);
alter table public.webhooks drop constraint if exists webhooks_url_check;
alter table public.webhooks add  constraint webhooks_url_check check (url ~* '^https?://');
alter table public.automation_runs drop constraint if exists automation_runs_status_check;
alter table public.offers  drop constraint if exists offers_frequency_check;

-- audit: the owner may record history on behalf of any team member (needed for the import)
drop policy if exists audit_ins on public.audit_log;
create policy audit_ins on public.audit_log for insert to authenticated
  with check (private.is_owner(workspace_id) or (private.is_member(workspace_id) and actor_id = private.my_member_id(workspace_id)));
create policy audit_del on public.audit_log for delete to authenticated using (private.is_owner(workspace_id));
