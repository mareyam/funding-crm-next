-- Highest deal and lead number in the workspace, so an agent (who only sees their own records)
-- never picks a code like D-1042 that already belongs to someone else's deal.
create or replace function public.crm_code_floor(ws uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when private.is_member(ws) then jsonb_build_object(
    'D-', coalesce((select max((split_part(code, '-', 2))::int) from public.deals where workspace_id = ws and code ~ '^D-[0-9]+$'), 0),
    'L-', coalesce((select max((split_part(code, '-', 2))::int) from public.leads where workspace_id = ws and code ~ '^L-[0-9]+$'), 0))
  else '{}'::jsonb end
$$;
revoke all on function public.crm_code_floor(uuid) from public, anon;
grant execute on function public.crm_code_floor(uuid) to authenticated;
