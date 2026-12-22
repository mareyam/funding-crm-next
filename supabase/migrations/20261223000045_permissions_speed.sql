-- Speed only: same people see the same rows. The list of deals a person may see is worked out once per page load
-- instead of once for every activity, submission, offer and document row.
begin;
create or replace function private.readable_deals() returns setof uuid
language sql stable security definer set search_path = '' rows 500 as $$
  select d.id from public.deals d
  join public.members m on m.workspace_id = d.workspace_id and m.user_id = (select auth.uid()) and m.active
  where case m.access
    when 'rep' then coalesce(d.owner_id = m.id, false)
    when 'accounting' then d.stage in ('FND','RNW') or exists (select 1 from public.fundings f where f.deal_id = d.id)
    else m.access in ('global_admin','admin','manager','processor','viewer') end
$$;
revoke all on function private.readable_deals() from public, anon;
grant execute on function private.readable_deals() to authenticated;

do $$ declare t text; begin
  foreach t in array array['activities','calendar_events','calls','conversations','documents','fundings','intake_items','offers','submissions','tasks'] loop
    execute format('alter policy %I on public.%I using (deal_id in (select private.readable_deals()))', t || '_read_team', t);
  end loop;
  -- these said "may change the deal", which is always a part of "may see the deal"
  foreach t in array array['documents','fundings','offers','submissions'] loop
    execute format('alter policy %I on public.%I using (deal_id in (select private.readable_deals()))', t || '_read', t);
  end loop;
end $$;
alter policy activities_read on public.activities using (deal_id in (select private.readable_deals()) or (lead_id is not null and private.can_see_lead(lead_id)));
alter policy acc_read on public.activities using (not (coalesce(extra, '{}'::jsonb) ?| array['funding','before','after']) or private.can_money(workspace_id));

create or replace view public.activities_team as
  select a.id, a.workspace_id, a.deal_id, a.lead_id, a.kind,
    case when a.extra ? 'before' then split_part(a.body, ':', 1) else a.body end as body,
    a.actor_id, a.occurred_at, a.created_at, a.code, coalesce(a.extra, '{}'::jsonb) - 'funding' - 'before' - 'after' as extra
  from public.activities a
  where a.deal_id in (select private.readable_deals()) or (a.lead_id is not null and private.can_see_lead(a.lead_id));
commit;
select 'speed update ready' as ok;
