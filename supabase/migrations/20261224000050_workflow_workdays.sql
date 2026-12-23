-- Nurture templates in the folder workflows (user, 12/23): waits that count workdays, and the saved values for the shared
-- [brackets] in the emails (phone, upload link, ...). Adds two fields and one function, and changes four functions so
-- they know about workdays. No record is deleted or changed. Safe to run twice. Sends nothing.
-- Run 20261224000049_workflow_everyone_in.sql first.
begin;

alter table public.email_workflow_steps add column if not exists workdays boolean not null default false; -- wait: 2 days = 2 workdays
alter table public.nurture_settings add column if not exists fill jsonb not null default '{}'::jsonb;

-- When a wait that began at p_from is over. Workdays: Monday to Friday in New York, at the same time of day.
create or replace function public.email_workflow_wait_end(p_from timestamptz, p_minutes integer, p_workdays boolean) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare t timestamp := p_from at time zone 'America/New_York'; n integer := round(p_minutes / 1440.0);
begin
  if not p_workdays then return p_from + make_interval(mins => p_minutes); end if;
  while n > 0 loop
    t := t + interval '1 day';
    if extract(isodow from t) < 6 then n := n - 1; end if;
  end loop;
  return t at time zone 'America/New_York';
end $$;

-- The four functions below are the same as before (000047, and 000049 for status) except for the workdays.
create or replace function public.email_workflow_enter(p_person uuid, p_step uuid) returns void
language plpgsql set search_path = '' as $$
declare s public.email_workflow_steps; p public.email_workflow_people;
begin
  select * into p from public.email_workflow_people where id = p_person;
  if p_step is null then
    update public.email_workflow_people set status = 'finished', step_id = null, tries = 0, updated_at = now() where id = p_person;
    insert into public.email_workflow_history(workspace_id, workflow_id, person_id, kind) values (p.workspace_id, p.workflow_id, p.id, 'finished');
    return;
  end if;
  select * into s from public.email_workflow_steps where id = p_step;
  update public.email_workflow_people set step_id = s.id, step_since = now(), tries = 0, updated_at = now(),
    due_at = case when s.kind = 'wait' then public.email_workflow_wait_end(now(), s.wait_minutes, s.workdays) else now() end where id = p_person;
end $$;

create or replace function public.email_workflow_save(p_ws uuid, p_workflow uuid, p_version integer, p_name text, p_steps jsonb, p_preview boolean default false)
returns jsonb language plpgsql set search_path = '' as $$
declare
  w public.email_workflows; p record; x jsonb; i integer := 0; ids uuid[] := '{}'; old_ids uuid[]; target uuid; k integer; pos integer; s public.email_workflow_steps;
  n_moved integer := 0; n_due integer := 0; n_finished integer := 0; n_people integer := 0; r jsonb;
begin
  select * into w from public.email_workflows where id = p_workflow and workspace_id = p_ws and status <> 'deleted' for update;
  if not found then raise exception 'This workflow does not exist any more.'; end if;
  if w.version <> p_version then raise exception 'Someone else changed this workflow. Reload the page, then make your change again.'; end if;
  if jsonb_typeof(p_steps) <> 'array' or jsonb_array_length(p_steps) > 100 then raise exception 'A workflow can have up to 100 steps.'; end if;

  -- nobody is moved or handed out for sending while this runs
  perform 1 from public.email_workflow_people where workflow_id = w.id and status = 'active' order by id for update;
  select coalesce(array_agg(id order by position), '{}') into old_ids from public.email_workflow_steps where workflow_id = w.id and removed_at is null;

  for x in select value from jsonb_array_elements(p_steps) loop
    i := i + 1;
    if (x->>'id')::uuid = any(ids) then raise exception 'The same step is in the list twice.'; end if;
    ids := ids || (x->>'id')::uuid;
    if w.status = 'active' and x->>'kind' = 'email' and (trim(coalesce(x->>'subject','')) = '' or trim(coalesce(x->>'body','')) = '') then
      raise exception 'Step %: write the subject and the text of the email first.', i; end if;
    if w.status = 'active' and x->>'kind' = 'wait' and coalesce((x->>'wait_minutes')::integer, 0) < 1 then raise exception 'Step %: choose how long to wait.', i; end if;
    select * into s from public.email_workflow_steps where id = (x->>'id')::uuid;
    if found then
      if s.workflow_id <> w.id or s.kind <> x->>'kind' then raise exception 'Step % does not belong to this workflow.', i; end if;
      update public.email_workflow_steps set position = i, subject = coalesce(x->>'subject',''), body = coalesce(x->>'body',''),
        wait_minutes = coalesce((x->>'wait_minutes')::integer, 0), workdays = coalesce((x->>'workdays')::boolean, false), removed_at = null, updated_at = now() where id = s.id;
    else
      insert into public.email_workflow_steps(id, workspace_id, workflow_id, position, kind, subject, body, wait_minutes, workdays)
      values ((x->>'id')::uuid, p_ws, w.id, i, x->>'kind', coalesce(x->>'subject',''), coalesce(x->>'body',''), coalesce((x->>'wait_minutes')::integer, 0), coalesce((x->>'workdays')::boolean, false));
    end if;
  end loop;
  if w.status = 'active' and i = 0 then raise exception 'An active workflow needs at least one step. Pause it first.'; end if;
  update public.email_workflow_steps set removed_at = now(), updated_at = now() where workflow_id = w.id and removed_at is null and not (id = any(ids));

  for p in select * from public.email_workflow_people where workflow_id = w.id and status = 'active' loop
    n_people := n_people + 1;
    if p.step_id = any(ids) then
      -- still on their step. A wait is counted again from when it began, with its new length.
      select * into s from public.email_workflow_steps where id = p.step_id;
      if s.kind = 'wait' then
        update public.email_workflow_people set due_at = public.email_workflow_wait_end(p.step_since, s.wait_minutes, s.workdays) where id = p.id;
        if p.due_at > now() and public.email_workflow_wait_end(p.step_since, s.wait_minutes, s.workdays) <= now() then n_due := n_due + 1; end if;
      end if;
      continue;
    end if;
    -- their step was removed (or the workflow had no steps yet): go on from the same place, never from the start
    pos := null;
    if p.step_id is null then pos := 0;
    else
      k := array_position(old_ids, p.step_id);
      -- the first step after theirs that is still there, plus any new steps put right in front of it
      select st.position into pos from public.email_workflow_steps st where st.id = any(old_ids[k + 1:]) and st.id = any(ids)
        order by array_position(old_ids, st.id) limit 1;
      if pos is not null then
        while pos > 1 and not (ids[pos - 1] = any(old_ids)) loop pos := pos - 1; end loop;
        pos := pos - 1;
      else
        -- nothing after theirs is left: whatever is new after the last step they had behind them
        select st.position into pos from public.email_workflow_steps st where st.id = any(old_ids[1:k - 1]) and st.id = any(ids)
          order by array_position(old_ids, st.id) desc limit 1;
        pos := coalesce(pos, 0);
      end if;
    end if;
    target := public.email_workflow_next(p.id, w.id, pos);
    if p.step_id is null and target is null then continue; end if;   -- still an empty workflow
    if p.step_id is not null then
      n_moved := n_moved + 1;
      insert into public.email_workflow_history(workspace_id, workflow_id, person_id, step_id, kind, detail)
      values (p_ws, w.id, p.id, target, 'moved', 'Their step was removed from the workflow: moved to the next step');
    end if;
    perform public.email_workflow_enter(p.id, target);
    if target is null then n_finished := n_finished + 1;
    elsif p.step_id is not null and p.due_at > now() and exists (select 1 from public.email_workflow_people where id = p.id and due_at <= now()) then n_due := n_due + 1; end if;
  end loop;

  update public.email_workflows set name = trim(p_name), version = version + 1, updated_at = now() where id = w.id;
  r := jsonb_build_object('version', w.version + 1, 'people', n_people, 'moved', n_moved, 'dueNow', n_due, 'finished', n_finished);
  if p_preview then raise exception '%', r::text using errcode = 'WFPRV'; end if;
  return r;
end $$;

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
        due_at = case when st.kind = 'wait' then public.email_workflow_wait_end(now(), st.wait_minutes, st.workdays) else now() end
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

create or replace function public.email_workflow_claim(p_ws uuid, p_limit integer) returns table(history_id uuid, person_id uuid, email text, name text, subject text, body text)
language plpgsql set search_path = '' as $$
#variable_conflict use_column
declare p public.email_workflow_people; s public.email_workflow_steps; hid uuid; why text; given integer := 0; guard integer;
begin
  for p in select q.* from public.email_workflow_people q join public.email_workflows w on w.id = q.workflow_id
      where q.workspace_id = p_ws and q.status = 'active' and q.due_at <= now() and q.step_id is not null and w.status = 'active'
        -- a workflow that counts in workdays sends nothing on Saturday and Sunday (New York): it waits for Monday
        and not (extract(isodow from now() at time zone 'America/New_York') > 5 and exists (select 1 from public.email_workflow_steps d
          where d.workflow_id = w.id and d.removed_at is null and d.kind = 'wait' and d.workdays))
        and not exists (select 1 from public.email_workflow_history h where h.person_id = q.id and h.status = 'sending')
      order by q.due_at, q.id limit 500 for update of q skip locked loop
    exit when given >= p_limit;
    -- a save or a pause that is running right now goes first: this workflow waits for the next run
    perform 1 from public.email_workflows w where w.id = p.workflow_id and w.status = 'active' for share skip locked;
    if not found then continue; end if;
    -- another run may have handed out this person's email between the search and the lock
    if exists (select 1 from public.email_workflow_history h where h.person_id = p.id and h.status = 'sending') then continue; end if;
    why := public.email_workflow_blocked(p_ws, p.email, p.phone);
    if why is not null then perform public.email_workflow_stop(p_ws, array[p.id], 'stopped', why, null); continue; end if;
    guard := 0;
    loop
      guard := guard + 1; exit when guard > 200;
      select * into s from public.email_workflow_steps where id = p.step_id;
      if s.kind = 'remove' then
        perform public.email_workflow_stop(p_ws, array[p.id], 'removed', 'Remove from Workflow step', null);
        exit;
      elsif s.kind = 'wait' then
        insert into public.email_workflow_history(workspace_id, workflow_id, person_id, step_id, kind) values (p_ws, p.workflow_id, p.id, s.id, 'waited');
        perform public.email_workflow_enter(p.id, public.email_workflow_next(p.id, p.workflow_id, s.position));
      else
        insert into public.email_workflow_history as h (workspace_id, workflow_id, person_id, step_id, kind, status, subject, body)
          values (p_ws, p.workflow_id, p.id, s.id, 'email', 'sending', s.subject, s.body)
          on conflict (person_id, step_id) where kind = 'email' do update set status = 'sending', subject = excluded.subject, body = excluded.body, detail = '', updated_at = now()
            where h.status in ('retry','failed') returning h.id into hid;
        if hid is not null then
          given := given + 1;
          history_id := hid; person_id := p.id; email := p.email; name := p.name; subject := s.subject; body := s.body;
          return next;
          hid := null;
          exit;
        end if;
        -- already sent before: go on
        perform public.email_workflow_enter(p.id, public.email_workflow_next(p.id, p.workflow_id, s.position));
      end if;
      select * into p from public.email_workflow_people where id = p.id;
      exit when p.status <> 'active' or p.due_at > now() or p.step_id is null;
    end loop;
  end loop;
end $$;

do $$ declare f text; begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'email\_workflow\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';
select 'DONE workflow: workdays' as done;
