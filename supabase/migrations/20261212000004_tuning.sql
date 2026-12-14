-- Funding CRM: performance tuning from the Supabase advisor.
-- 1. index every foreign key that had no covering index
create index activities_actor_idx      on public.activities(actor_id);
create index activities_ws_idx         on public.activities(workspace_id);
create index ads_ws_idx                on public.ads(workspace_id);
create index audit_actor_idx           on public.audit_log(actor_id);
create index calendar_deal_idx         on public.calendar_events(deal_id);
create index calendar_lead_idx         on public.calendar_events(lead_id);
create index calendar_owner_idx        on public.calendar_events(owner_id);
create index calls_by_member_idx       on public.calls(by_member);
create index campaigns_ws_idx          on public.campaigns(workspace_id);
create index conversations_lead_idx    on public.conversations(lead_id);
create index conversations_ws_idx      on public.conversations(workspace_id);
create index deals_lead_idx            on public.deals(lead_id);
create index documents_uploaded_by_idx on public.documents(uploaded_by);
create index documents_ws_idx          on public.documents(workspace_id);
create index rules_ws_idx              on public.eligibility_rules(workspace_id);
create index fundings_offer_idx        on public.fundings(offer_id);
create index invites_invited_by_idx    on public.invites(invited_by);
create index invites_member_idx        on public.invites(member_id);
create index leads_converted_deal_idx  on public.leads(converted_deal_id);
create index guideline_changed_by_idx  on public.lender_guideline_changes(changed_by);
create index guideline_ws_idx          on public.lender_guideline_changes(workspace_id);
create index messages_ws_idx           on public.messages(workspace_id);
create index notifications_ws_idx      on public.notifications(workspace_id);
create index offers_ws_idx             on public.offers(workspace_id);
create index phone_numbers_ws_idx      on public.phone_numbers(workspace_id);
create index submissions_ws_idx        on public.submissions(workspace_id);
create index tasks_ws_idx              on public.tasks(workspace_id);
create index webhooks_ws_idx           on public.webhooks(workspace_id);

-- 2. members: one SELECT policy instead of two
drop policy members_write on public.members;
create policy members_ins on public.members for insert to authenticated with check (private.is_owner(workspace_id));
create policy members_upd on public.members for update to authenticated using (private.is_owner(workspace_id)) with check (private.is_owner(workspace_id));
create policy members_del on public.members for delete to authenticated using (private.is_owner(workspace_id));
