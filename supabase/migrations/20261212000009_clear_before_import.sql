-- Owner-only, and only before the workspace is set up: remove rows left by a failed first import,
-- so retrying the import never creates duplicates. Does nothing once the workspace is initialized.
create or replace function public.crm_clear_uninitialized(ws uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_owner(ws) then raise exception 'not allowed'; end if;
  if (select initialized_at from public.workspaces where id = ws) is not null then return; end if;
  delete from public.activities where workspace_id = ws;
  delete from public.documents where workspace_id = ws;
  delete from public.fundings where workspace_id = ws;
  delete from public.offers where workspace_id = ws;
  delete from public.submissions where workspace_id = ws;
  delete from public.tasks where workspace_id = ws;
  delete from public.intake_items where workspace_id = ws;
  delete from public.calls where workspace_id = ws;
  delete from public.conversations where workspace_id = ws;
  delete from public.deals where workspace_id = ws;
  delete from public.leads where workspace_id = ws;
  delete from public.lender_guideline_changes where workspace_id = ws;
  delete from public.lenders where workspace_id = ws;
  delete from public.contacts where workspace_id = ws;
  delete from public.do_not_call where workspace_id = ws;
  delete from public.campaigns where workspace_id = ws;
  delete from public.ads where workspace_id = ws;
  delete from public.automation_runs where workspace_id = ws;
  delete from public.audit_log where workspace_id = ws;
  delete from public.eligibility_rules where workspace_id = ws;
  delete from public.webhooks where workspace_id = ws;
  delete from public.phone_numbers where workspace_id = ws;
  delete from public.members where workspace_id = ws and user_id is null
    and id not in (select member_id from public.invites where workspace_id = ws and member_id is not null);
end $$;
revoke all on function public.crm_clear_uninitialized(uuid) from public, anon;
grant execute on function public.crm_clear_uninitialized(uuid) to authenticated;
