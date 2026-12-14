-- Funding CRM: Row Level Security.
-- Owner: full access to the workspace. Agent: own leads and deals, plus everything attached to them.
-- Shared reference data (lenders, stages, products, contacts) is readable by every member.

create or replace function private.can_see_deal(deal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.deals d
    where d.id = deal
      and (private.is_owner(d.workspace_id) or d.owner_id = private.my_member_id(d.workspace_id)))
$$;
create or replace function private.can_see_lead(lead uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.leads l
    where l.id = lead
      and (private.is_owner(l.workspace_id) or l.owner_id = private.my_member_id(l.workspace_id)))
$$;
create or replace function private.can_see_merchant(m uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.merchants x where x.id = m and private.is_owner(x.workspace_id))
      or exists (select 1 from public.deals d where d.merchant_id = m and private.can_see_deal(d.id))
      or exists (select 1 from public.leads l where l.merchant_id = m and private.can_see_lead(l.id))
$$;
grant execute on function private.can_see_deal(uuid), private.can_see_lead(uuid), private.can_see_merchant(uuid) to authenticated;

-- enable RLS everywhere; anon gets nothing
do $$ declare t text; begin
  foreach t in array array['workspaces','profiles','members','invites','pipeline_stages','products','workflows',
    'eligibility_rules','integrations','webhooks','phone_numbers','lenders','lender_guideline_changes','merchants',
    'leads','deals','submissions','offers','fundings','documents','activities','tasks','calendar_events','contacts',
    'intake_items','calls','conversations','messages','do_not_call','campaigns','ads','automation_runs','audit_log',
    'notifications','sheet_imports'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;
revoke all on public.calendar_items from anon;

-- workspace + people
create policy ws_read   on public.workspaces for select to authenticated using (private.is_member(id));
create policy ws_update on public.workspaces for update to authenticated using (private.is_owner(id)) with check (private.is_owner(id));

create policy profile_self_read   on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profile_self_update on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy members_read  on public.members for select to authenticated using (private.is_member(workspace_id));
create policy members_write on public.members for all to authenticated
  using (private.is_owner(workspace_id)) with check (private.is_owner(workspace_id));

create policy invites_owner on public.invites for all to authenticated
  using (private.is_owner(workspace_id)) with check (private.is_owner(workspace_id));

-- reference data: members read, owner writes
do $$ declare t text; begin
  foreach t in array array['pipeline_stages','products','workflows','eligibility_rules','phone_numbers','lenders',
    'lender_guideline_changes','campaigns','ads'] loop
    execute format('create policy %I on public.%I for select to authenticated using (private.is_member(workspace_id))', t||'_read', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (private.is_owner(workspace_id))', t||'_ins', t);
    execute format('create policy %I on public.%I for update to authenticated using (private.is_owner(workspace_id)) with check (private.is_owner(workspace_id))', t||'_upd', t);
    execute format('create policy %I on public.%I for delete to authenticated using (private.is_owner(workspace_id))', t||'_del', t);
  end loop;
end $$;

-- owner-only data (webhook URLs, integration config, automation log, import ledger)
do $$ declare t text; begin
  foreach t in array array['integrations','webhooks','automation_runs','sheet_imports'] loop
    execute format('create policy %I on public.%I for all to authenticated using (private.is_owner(workspace_id)) with check (private.is_owner(workspace_id))', t||'_owner', t);
  end loop;
end $$;

-- merchants
create policy merchants_read on public.merchants for select to authenticated using (private.can_see_merchant(id));
create policy merchants_ins  on public.merchants for insert to authenticated with check (private.is_member(workspace_id));
create policy merchants_upd  on public.merchants for update to authenticated
  using (private.can_see_merchant(id)) with check (private.is_member(workspace_id));
create policy merchants_del  on public.merchants for delete to authenticated using (private.is_owner(workspace_id));

-- leads and deals: owner all; agent only rows they own, and cannot hand them to someone else
do $$ declare t text; begin
  foreach t in array array['leads','deals'] loop
    execute format($f$create policy %I on public.%I for select to authenticated
      using (private.is_owner(workspace_id) or owner_id = private.my_member_id(workspace_id))$f$, t||'_read', t);
    execute format($f$create policy %I on public.%I for insert to authenticated
      with check (private.is_owner(workspace_id) or (private.is_member(workspace_id) and owner_id = private.my_member_id(workspace_id)))$f$, t||'_ins', t);
    execute format($f$create policy %I on public.%I for update to authenticated
      using (private.is_owner(workspace_id) or owner_id = private.my_member_id(workspace_id))
      with check (private.is_owner(workspace_id) or owner_id = private.my_member_id(workspace_id))$f$, t||'_upd', t);
    execute format('create policy %I on public.%I for delete to authenticated using (private.is_owner(workspace_id))', t||'_del', t);
  end loop;
end $$;

-- rows that belong to a deal: follow the deal
do $$ declare t text; begin
  foreach t in array array['submissions','offers','documents'] loop
    execute format('create policy %I on public.%I for select to authenticated using (private.can_see_deal(deal_id))', t||'_read', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (private.can_see_deal(deal_id))', t||'_ins', t);
    execute format('create policy %I on public.%I for update to authenticated using (private.can_see_deal(deal_id)) with check (private.can_see_deal(deal_id))', t||'_upd', t);
    execute format('create policy %I on public.%I for delete to authenticated using (private.can_see_deal(deal_id))', t||'_del', t);
  end loop;
end $$;
-- fundings drive commission: agents can read and record, only owner can change or remove
create policy fundings_read on public.fundings for select to authenticated using (private.can_see_deal(deal_id));
create policy fundings_ins  on public.fundings for insert to authenticated with check (private.can_see_deal(deal_id));
create policy fundings_upd  on public.fundings for update to authenticated using (private.is_owner(workspace_id)) with check (private.is_owner(workspace_id));
create policy fundings_del  on public.fundings for delete to authenticated using (private.is_owner(workspace_id));

-- history is append-only for agents
create policy activities_read on public.activities for select to authenticated
  using ((deal_id is not null and private.can_see_deal(deal_id)) or (lead_id is not null and private.can_see_lead(lead_id)));
create policy activities_ins on public.activities for insert to authenticated
  with check ((deal_id is not null and private.can_see_deal(deal_id)) or (lead_id is not null and private.can_see_lead(lead_id)));
create policy activities_del on public.activities for delete to authenticated using (private.is_owner(workspace_id));

-- tasks, calendar events, calls, conversations: own, or attached to something visible
do $$ declare t text; o text; begin
  foreach t in array array['tasks','calendar_events','calls','conversations'] loop
    o := case when t = 'calls' then 'by_member' when t = 'conversations' then 'null::uuid' else 'owner_id' end;
    execute format($f$create policy %I on public.%I for all to authenticated
      using (private.is_owner(workspace_id) or %s = private.my_member_id(workspace_id)
             or (deal_id is not null and private.can_see_deal(deal_id))
             or (lead_id is not null and private.can_see_lead(lead_id)))
      with check (private.is_member(workspace_id) and (private.is_owner(workspace_id) or %s = private.my_member_id(workspace_id)
             or (deal_id is not null and private.can_see_deal(deal_id))
             or (lead_id is not null and private.can_see_lead(lead_id))))$f$, t||'_access', t, o, o);
  end loop;
end $$;
create policy messages_access on public.messages for all to authenticated
  using (exists (select 1 from public.conversations c where c.id = conversation_id))
  with check (exists (select 1 from public.conversations c where c.id = conversation_id));

-- shared work lists
create policy contacts_read on public.contacts for select to authenticated using (private.is_member(workspace_id));
create policy contacts_ins  on public.contacts for insert to authenticated with check (private.is_member(workspace_id));
create policy contacts_upd  on public.contacts for update to authenticated using (private.is_member(workspace_id)) with check (private.is_member(workspace_id));
create policy contacts_del  on public.contacts for delete to authenticated using (private.is_owner(workspace_id));

create policy dnc_read on public.do_not_call for select to authenticated using (private.is_member(workspace_id));
create policy dnc_ins  on public.do_not_call for insert to authenticated with check (private.is_member(workspace_id));
create policy dnc_del  on public.do_not_call for delete to authenticated using (private.is_owner(workspace_id));

-- intake: owner sees the whole inbox; agents see items on their deals
create policy intake_read on public.intake_items for select to authenticated
  using (private.is_owner(workspace_id) or (deal_id is not null and private.can_see_deal(deal_id)));
create policy intake_ins  on public.intake_items for insert to authenticated with check (private.is_member(workspace_id));
create policy intake_upd  on public.intake_items for update to authenticated
  using (private.is_owner(workspace_id) or (deal_id is not null and private.can_see_deal(deal_id)))
  with check (private.is_owner(workspace_id) or (deal_id is not null and private.can_see_deal(deal_id)));
create policy intake_del  on public.intake_items for delete to authenticated using (private.is_owner(workspace_id));

-- audit log: anyone writes their own entries, only owner reads, nobody edits
create policy audit_read on public.audit_log for select to authenticated using (private.is_owner(workspace_id));
create policy audit_ins  on public.audit_log for insert to authenticated
  with check (private.is_member(workspace_id) and actor_id = private.my_member_id(workspace_id));

-- notifications: your own only
create policy notif_read on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy notif_upd  on public.notifications for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy notif_ins  on public.notifications for insert to authenticated with check (private.is_member(workspace_id));
create policy notif_del  on public.notifications for delete to authenticated using (user_id = (select auth.uid()));

-- ---------- Storage: private bucket for deal documents ----------
-- path: <workspace_id>/<deal_id>/<file name>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('deal-documents', 'deal-documents', false, 26214400,
        array['application/pdf','image/png','image/jpeg','image/heic','image/webp','text/csv',
              'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do nothing;

create or replace function private.can_see_doc_path(path text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare parts text[] := string_to_array(path, '/'); d uuid;
begin
  if array_length(parts, 1) < 3 then return false; end if;
  begin d := parts[2]::uuid; exception when others then return false; end;
  return exists (select 1 from public.deals x where x.id = d and x.workspace_id::text = parts[1])
         and private.can_see_deal(d);
end $$;
grant execute on function private.can_see_doc_path(text) to authenticated;

create policy deal_docs_read on storage.objects for select to authenticated
  using (bucket_id = 'deal-documents' and private.can_see_doc_path(name));
create policy deal_docs_ins  on storage.objects for insert to authenticated
  with check (bucket_id = 'deal-documents' and private.can_see_doc_path(name));
create policy deal_docs_upd  on storage.objects for update to authenticated
  using (bucket_id = 'deal-documents' and private.can_see_doc_path(name))
  with check (bucket_id = 'deal-documents' and private.can_see_doc_path(name));
create policy deal_docs_del  on storage.objects for delete to authenticated
  using (bucket_id = 'deal-documents' and private.can_see_doc_path(name));
