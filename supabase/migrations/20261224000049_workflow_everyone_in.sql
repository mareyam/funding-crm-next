-- Everyone in a Nurture folder is in its email workflow by default, and one person can be paused (user, 12/23).
-- Adds a "paused" status and two functions, and changes one (first Activate starts everyone at step 1).
-- No record is deleted or changed. Safe to run twice. Sends nothing.
begin;

alter table public.email_workflow_people drop constraint if exists email_workflow_people_status_check;
alter table public.email_workflow_people add constraint email_workflow_people_status_check
  check (status in ('active','paused','finished','removed','replied','opted_out','stopped','failed'));
alter table public.email_workflow_history drop constraint if exists email_workflow_history_kind_check;
alter table public.email_workflow_history add constraint email_workflow_history_kind_check
  check (kind in ('added','email','waited','moved','finished','paused','resumed','removed','replied','opted_out','stopped','failed'));

-- Adds the people of a folder who were never in its workflow (null = every folder). Someone who is paused, removed, finished
-- or replied is left alone. Only a NEW deal brings back a person who was stopped because their earlier deal moved on.
create or replace function public.email_workflow_sync(p_ws uuid, p_workflow uuid default null) returns integer
language plpgsql set search_path = '' as $$
declare w record; list jsonb; r jsonb; n integer := 0;
begin
  for w in select id, folder from public.email_workflows where workspace_id = p_ws and folder is not null and status <> 'deleted'
      and (p_workflow is null or id = p_workflow) order by id for update loop
    select jsonb_agg(to_jsonb(x)) into list from (
      select distinct on (lower(trim(m.email))) lower(trim(m.email)) as email, m.contact_name as name, m.business, m.phone, m.deal_id
      from public.nurture_merchants m left join public.email_workflow_people p on p.workflow_id = w.id and p.email = lower(trim(m.email))
      where m.workspace_id = p_ws and coalesce(m.sequence, 'offer') = w.folder and m.status in ('not_started','drafts_ready','active','no_response')
        and coalesce(m.excluded_reason, '') = '' and lower(trim(m.email)) ~ '^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$'
        and (p.id is null or (p.status = 'stopped' and m.created_at > p.updated_at))
      order by lower(trim(m.email)), m.created_at desc) x;
    if list is null then continue; end if;
    r := public.email_workflow_add(p_ws, w.id, list, null);
    -- marks who came from the folder: only they leave again when the folder's own rules say so
    update public.email_workflow_history h set detail = 'From the folder' from public.email_workflow_people p
      where p.id = h.person_id and p.workflow_id = w.id and h.kind = 'added' and h.at = now() and h.actor_id is null
        and p.email in (select e->>'email' from jsonb_array_elements(list) e);
    n := n + (r->>'added')::integer + (r->>'back')::integer;
  end loop;
  return n;
end $$;

-- Pause or resume people. Resume goes on where they stopped. joined_at is not touched, so a reply during the pause still counts.
create or replace function public.email_workflow_pause(p_ws uuid, p_people uuid[], p_pause boolean, p_actor uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare p public.email_workflow_people; n integer := 0; blocked jsonb := '[]'; why text; pos integer; target uuid;
begin
  -- same order of locks as saving: the workflow first
  perform 1 from public.email_workflows where id in (select workflow_id from public.email_workflow_people where id = any(p_people)) order by id for update;
  for p in select * from public.email_workflow_people where workspace_id = p_ws and id = any(p_people)
      and status = case when p_pause then 'active' else 'paused' end order by id for update loop
    if p_pause then
      update public.email_workflow_people set status = 'paused', note = 'Paused by hand', updated_at = now() where id = p.id;
      insert into public.email_workflow_history(workspace_id, workflow_id, person_id, step_id, kind, actor_id) values (p_ws, p.workflow_id, p.id, p.step_id, 'paused', p_actor);
      n := n + 1; continue;
    end if;
    why := public.email_workflow_blocked(p_ws, p.email, p.phone);
    if why is not null then blocked := blocked || jsonb_build_object('email', p.email, 'why', why); continue; end if;
    update public.email_workflow_people set status = 'active', note = '', tries = 0, updated_at = now() where id = p.id;
    insert into public.email_workflow_history(workspace_id, workflow_id, person_id, step_id, kind, actor_id) values (p_ws, p.workflow_id, p.id, p.step_id, 'resumed', p_actor);
    n := n + 1;
    pos := null;
    select position into pos from public.email_workflow_steps where id = p.step_id and removed_at is null;
    -- their step was removed during the pause: after the last step they were given
    if pos is null then select max(s.position) + 1 into pos from public.email_workflow_history h join public.email_workflow_steps s on s.id = h.step_id
      where h.person_id = p.id and h.kind in ('email','waited') and s.removed_at is null; end if;
    target := public.email_workflow_next(p.id, p.workflow_id, coalesce(pos, 1) - 1);
    if target is not null and target is distinct from p.step_id then perform public.email_workflow_enter(p.id, target);
    elsif target is null and exists (select 1 from public.email_workflow_steps where workflow_id = p.workflow_id and removed_at is null) then
      perform public.email_workflow_enter(p.id, null); end if;
  end loop;
  return jsonb_build_object('done', n, 'blocked', blocked);
end $$;

-- Same as in 20261224000047, except: the first Activate puts everyone on step 1 (people now join while it is still being
-- written), and deleting also stops the paused people.
create or replace function public.email_workflow_status(p_ws uuid, p_workflow uuid, p_status text, p_actor uuid) returns void
language plpgsql set search_path = '' as $$
declare w public.email_workflows; s record; n integer := 0;
begin
  select * into w from public.email_workflows where id = p_workflow and workspace_id = p_ws and status <> 'deleted' for update;
  if not found then raise exception 'This workflow does not exist any more.'; end if;
  if p_status not in ('active','paused','deleted') then raise exception 'Unknown status.'; end if;
  if p_status = 'active' then
    for s in select * from public.email_workflow_steps where workflow_id = w.id and removed_at is null order by position loop
      n := n + 1;
      if s.kind = 'email' and (trim(s.subject) = '' or trim(s.body) = '') then raise exception 'Step %: write the subject and the text of the email first.', n; end if;
      if s.kind = 'wait' and s.wait_minutes < 1 then raise exception 'Step %: choose how long to wait.', n; end if;
    end loop;
    if n = 0 then raise exception 'Add at least one step first.'; end if;
    if w.activated_at is null then
      update public.email_workflow_people p set step_id = st.id, step_since = now(),
        due_at = now() + make_interval(mins => case when st.kind = 'wait' then st.wait_minutes else 0 end)
      from (select * from public.email_workflow_steps where workflow_id = w.id and removed_at is null order by position limit 1) st
      where p.workflow_id = w.id and p.status in ('active','paused');
    end if;
  end if;
  if p_status = 'deleted' then
    insert into public.email_workflow_history(workspace_id, workflow_id, person_id, step_id, kind, detail, actor_id)
      select p_ws, w.id, id, step_id, 'stopped', 'The workflow was deleted', p_actor from public.email_workflow_people where workflow_id = w.id and status in ('active','paused');
    update public.email_workflow_people set status = 'stopped', note = 'The workflow was deleted', updated_at = now() where workflow_id = w.id and status in ('active','paused');
  end if;
  update public.email_workflows set status = p_status, activated_at = case when p_status = 'active' then coalesce(activated_at, now()) else activated_at end, updated_at = now() where id = w.id;
end $$;

do $$ declare f text; begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'email\_workflow\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';
select 'DONE workflow: everyone in, pause one person' as done;
