-- Manual email Workflow Builder (user, 12/23). Only adds: 4 new tables and their functions. No existing table, record,
-- permission or automation is changed. ("workflows" is already used by the old Automations page, so these are email_workflow*.)
--
-- How a person's place is kept: email_workflow_people.step_id is the step they are ON (waiting in, or about to do).
-- Steps keep the same id for life, so editing a workflow never loses anyone's place. An email is one history row per
-- person and step (unique), so the same step can never be sent to the same person twice.

begin;

create table if not exists public.email_workflows (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name         text not null check (length(trim(name)) between 1 and 120),
  status       text not null default 'draft' check (status in ('draft','active','paused','deleted')),
  version      integer not null default 1,             -- goes up on every save, so two editors cannot overwrite each other
  activated_at timestamptz,
  created_by   uuid references public.members(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists email_workflows_ws on public.email_workflows(workspace_id, status);

create table if not exists public.email_workflow_steps (
  id           uuid primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  workflow_id  uuid not null references public.email_workflows(id) on delete cascade,
  position     integer not null,
  kind         text not null check (kind in ('email','wait','remove')),
  subject      text not null default '',
  body         text not null default '',
  wait_minutes integer not null default 0 check (wait_minutes between 0 and 525600),
  removed_at   timestamptz,                             -- a removed step is kept for the history
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists email_workflow_steps_wf on public.email_workflow_steps(workflow_id, position) where removed_at is null;

create table if not exists public.email_workflow_people (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  workflow_id  uuid not null references public.email_workflows(id) on delete cascade,
  email        text not null check (email = lower(email) and email ~ '^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$'),
  name         text not null default '',
  business     text not null default '',
  phone        text not null default '',
  deal_id      uuid references public.deals(id) on delete set null,
  status       text not null default 'active' check (status in ('active','finished','removed','replied','opted_out','stopped','failed')),
  step_id      uuid references public.email_workflow_steps(id) on delete set null,
  step_since   timestamptz not null default now(),      -- when they reached this step (a wait counts from here)
  due_at       timestamptz not null default now(),
  tries        integer not null default 0,
  note         text not null default '',                -- why they stopped
  joined_at    timestamptz not null default now(),      -- last time they were added
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (workflow_id, email)                           -- nobody is in the same workflow twice
);
create index if not exists email_workflow_people_due on public.email_workflow_people(workspace_id, due_at) where status = 'active';
create index if not exists email_workflow_people_email on public.email_workflow_people(workspace_id, email);

create table if not exists public.email_workflow_history (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  workflow_id  uuid not null references public.email_workflows(id) on delete cascade,
  person_id    uuid not null references public.email_workflow_people(id) on delete cascade,
  step_id      uuid references public.email_workflow_steps(id) on delete set null,
  kind         text not null check (kind in ('added','email','waited','moved','finished','removed','replied','opted_out','stopped','failed')),
  status       text check (status in ('sending','retry','sent','failed')),   -- emails only
  subject      text not null default '',
  body         text not null default '',
  detail       text not null default '',
  gmail_message_id text,
  gmail_thread_id  text,
  actor_id     uuid references public.members(id) on delete set null,
  at           timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index if not exists email_workflow_history_once on public.email_workflow_history(person_id, step_id) where kind = 'email';
create index if not exists email_workflow_history_person on public.email_workflow_history(person_id, at);
create index if not exists email_workflow_history_sending on public.email_workflow_history(workspace_id, updated_at) where status = 'sending';

-- Read: the same people who can open Nurture today. Every change goes through the server.
do $$ declare t text; begin
  foreach t in array array['email_workflows','email_workflow_steps','email_workflow_people','email_workflow_history'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.is_owner(workspace_id))', t || '_read', t);
  end loop;
end $$;

-- ---------- moving people ----------
-- Puts a person on a step (null = nothing left: finished).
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
    due_at = now() + make_interval(mins => case when s.kind = 'wait' then s.wait_minutes else 0 end) where id = p_person;
end $$;

-- The next step after a position. An email this person already got is skipped.
create or replace function public.email_workflow_next(p_person uuid, p_workflow uuid, p_after integer) returns uuid
language sql stable set search_path = '' as $$
  select s.id from public.email_workflow_steps s
  where s.workflow_id = p_workflow and s.removed_at is null and s.position > p_after
    and not (s.kind = 'email' and exists (select 1 from public.email_workflow_history h
      where h.person_id = p_person and h.step_id = s.id and h.kind = 'email' and h.status in ('sending','sent')))
  order by s.position limit 1
$$;

-- ---------- saving ----------
-- Saves the name and the steps in one go, and moves the people who are affected. p_steps is the whole list in order:
-- [{id, kind, subject, body, wait_minutes}]. With p_preview nothing is saved: the numbers come back as an error (code WFPRV).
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
        wait_minutes = coalesce((x->>'wait_minutes')::integer, 0), removed_at = null, updated_at = now() where id = s.id;
    else
      insert into public.email_workflow_steps(id, workspace_id, workflow_id, position, kind, subject, body, wait_minutes)
      values ((x->>'id')::uuid, p_ws, w.id, i, x->>'kind', coalesce(x->>'subject',''), coalesce(x->>'body',''), coalesce((x->>'wait_minutes')::integer, 0));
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
        update public.email_workflow_people set due_at = p.step_since + make_interval(mins => s.wait_minutes) where id = p.id;
        if p.due_at > now() and p.step_since + make_interval(mins => s.wait_minutes) <= now() then n_due := n_due + 1; end if;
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

-- ---------- activate, pause, delete ----------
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
    -- first time on: a wait at the start counts from now, not from when people were added to the draft
    if w.activated_at is null then
      update public.email_workflow_people p set step_since = now(),
        due_at = now() + make_interval(mins => case when st.kind = 'wait' then st.wait_minutes else 0 end)
      from public.email_workflow_steps st where p.workflow_id = w.id and p.status = 'active' and st.id = p.step_id;
    end if;
  end if;
  if p_status = 'deleted' then
    insert into public.email_workflow_history(workspace_id, workflow_id, person_id, step_id, kind, detail, actor_id)
      select p_ws, w.id, id, step_id, 'stopped', 'The workflow was deleted', p_actor from public.email_workflow_people where workflow_id = w.id and status = 'active';
    update public.email_workflow_people set status = 'stopped', note = 'The workflow was deleted', updated_at = now() where workflow_id = w.id and status = 'active';
  end if;
  update public.email_workflows set status = p_status, activated_at = case when p_status = 'active' then coalesce(activated_at, now()) else activated_at end, updated_at = now() where id = w.id;
end $$;

-- ---------- adding and removing people ----------
-- Why this address may not get workflow emails (null = it may).
create or replace function public.email_workflow_blocked(p_ws uuid, p_email text, p_phone text) returns text
language sql stable set search_path = '' as $$
  select case
    when exists (select 1 from public.nurture_merchants m where m.workspace_id = p_ws and lower(m.email) = p_email and m.status = 'opted_out') then 'Opted out'
    when exists (select 1 from public.email_workflow_people w where w.workspace_id = p_ws and w.email = p_email and w.status = 'opted_out') then 'Opted out'
    when length(regexp_replace(p_phone, '\D', '', 'g')) >= 10 and exists (select 1 from public.do_not_call d where d.workspace_id = p_ws
      and right(regexp_replace(d.phone, '\D', '', 'g'), 10) = right(regexp_replace(p_phone, '\D', '', 'g'), 10)) then 'On Do Not Call' end
$$;

-- p_people: [{email, name, business, phone, deal_id}]. Someone who was removed, held or had replied goes on where they stopped.
create or replace function public.email_workflow_add(p_ws uuid, p_workflow uuid, p_people jsonb, p_actor uuid) returns jsonb
language plpgsql set search_path = '' as $$
declare w public.email_workflows; x jsonb; old public.email_workflow_people; pid uuid; em text; why text; target uuid; pos integer;
  n_added integer := 0; n_back integer := 0; n_in integer := 0; n_done integer := 0; blocked jsonb := '[]';
begin
  select * into w from public.email_workflows where id = p_workflow and workspace_id = p_ws and status <> 'deleted' for update;
  if not found then raise exception 'This workflow does not exist any more.'; end if;
  for x in select value from jsonb_array_elements(p_people) loop
    em := lower(trim(x->>'email'));
    select * into old from public.email_workflow_people where workflow_id = w.id and email = em for update;
    if found and old.status = 'active' then n_in := n_in + 1; continue; end if;
    if found and old.status = 'finished' then n_done := n_done + 1; continue; end if;
    why := public.email_workflow_blocked(p_ws, em, coalesce(x->>'phone', ''));
    if why is not null then blocked := blocked || jsonb_build_object('email', em, 'why', why); continue; end if;
    if old.id is not null then
      select position into pos from public.email_workflow_steps where id = old.step_id and removed_at is null;
      -- their step is gone since: after the last step they were given
      if pos is null then select max(s.position) + 1 into pos from public.email_workflow_history h join public.email_workflow_steps s on s.id = h.step_id
        where h.person_id = old.id and h.kind in ('email','waited') and s.removed_at is null; end if;
      update public.email_workflow_people set status = 'active', note = '', joined_at = now(), updated_at = now() where id = old.id;
      pid := old.id; n_back := n_back + 1;
      insert into public.email_workflow_history(workspace_id, workflow_id, person_id, kind, detail, actor_id) values (p_ws, w.id, pid, 'added', 'Added back: goes on where they stopped', p_actor);
      target := public.email_workflow_next(pid, w.id, coalesce(pos, 1) - 1);
    else
      insert into public.email_workflow_people(workspace_id, workflow_id, email, name, business, phone, deal_id)
        values (p_ws, w.id, em, coalesce(x->>'name',''), coalesce(x->>'business',''), coalesce(x->>'phone',''), nullif(x->>'deal_id','')::uuid) returning id into pid;
      n_added := n_added + 1;
      insert into public.email_workflow_history(workspace_id, workflow_id, person_id, kind, actor_id) values (p_ws, w.id, pid, 'added', p_actor);
      target := public.email_workflow_next(pid, w.id, 0);
    end if;
    if target is not null then
      -- added back in the middle of a wait: that wait goes on, it does not begin again
      if old.id is not null and target = old.step_id then update public.email_workflow_people set tries = 0 where id = pid;
      else perform public.email_workflow_enter(pid, target); end if;
    elsif old.id is not null and exists (select 1 from public.email_workflow_steps where workflow_id = w.id and removed_at is null) then perform public.email_workflow_enter(pid, null);
    end if;
  end loop;
  return jsonb_build_object('added', n_added, 'back', n_back, 'alreadyIn', n_in, 'finished', n_done, 'blocked', blocked);
end $$;

-- Stops people: 'removed' by hand, 'replied' or 'opted_out' after a reply.
create or replace function public.email_workflow_stop(p_ws uuid, p_people uuid[], p_status text, p_note text, p_actor uuid) returns integer
language plpgsql set search_path = '' as $$
declare n integer;
begin
  if p_status not in ('removed','replied','opted_out','stopped') then raise exception 'Unknown status.'; end if;
  with u as (update public.email_workflow_people set status = p_status, note = p_note, updated_at = now()
      where workspace_id = p_ws and id = any(p_people) and (status = 'active' or (status = 'failed' and p_status = 'removed')) returning *),
    h as (insert into public.email_workflow_history(workspace_id, workflow_id, person_id, step_id, kind, detail, actor_id)
      select workspace_id, workflow_id, id, step_id, p_status, p_note, p_actor from u returning 1)
  select count(*) into n from h;
  return n;
end $$;

-- ---------- running ----------
-- Moves everyone who is due and hands out up to p_limit emails to send. A handed-out email is marked 'sending' first, so
-- two runs at the same time never get the same one, and one person has at most one email on its way.
create or replace function public.email_workflow_claim(p_ws uuid, p_limit integer) returns table(history_id uuid, person_id uuid, email text, name text, subject text, body text)
language plpgsql set search_path = '' as $$
#variable_conflict use_column
declare p public.email_workflow_people; s public.email_workflow_steps; hid uuid; why text; given integer := 0; guard integer;
begin
  for p in select q.* from public.email_workflow_people q join public.email_workflows w on w.id = q.workflow_id
      where q.workspace_id = p_ws and q.status = 'active' and q.due_at <= now() and q.step_id is not null and w.status = 'active'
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

-- What happened to a handed-out email. p_result: 'sent', or 'retry' (Gmail said no: held after 3 tries).
create or replace function public.email_workflow_result(p_history uuid, p_result text, p_message text, p_thread text, p_error text) returns text
language plpgsql set search_path = '' as $$
declare h public.email_workflow_history; p public.email_workflow_people; s public.email_workflow_steps;
begin
  select q.* into p from public.email_workflow_people q join public.email_workflow_history x on x.person_id = q.id where x.id = p_history for update of q;
  select * into h from public.email_workflow_history where id = p_history for update;
  if h.id is null or h.status <> 'sending' then return coalesce(h.status, 'gone'); end if;
  if p_result = 'sent' then
    update public.email_workflow_history set status = 'sent', gmail_message_id = p_message, gmail_thread_id = p_thread, detail = '', at = now(), updated_at = now() where id = h.id;
    -- if a save moved them while it was sending, they are already on the right step
    if p.step_id = h.step_id then
      select * into s from public.email_workflow_steps where id = h.step_id;
      if p.status = 'active' then perform public.email_workflow_enter(p.id, public.email_workflow_next(p.id, p.workflow_id, s.position)); end if;
    end if;
    return 'sent';
  end if;
  if p.step_id = h.step_id and p.tries >= 2 then
    update public.email_workflow_history set status = 'failed', detail = left(p_error, 500), updated_at = now() where id = h.id;
    if p.status = 'active' then
      update public.email_workflow_people set status = 'failed', tries = 3, note = left(p_error, 500), updated_at = now() where id = p.id;
      insert into public.email_workflow_history(workspace_id, workflow_id, person_id, step_id, kind, detail) values (p.workspace_id, p.workflow_id, p.id, h.step_id, 'failed', left(p_error, 500));
    end if;
    return 'failed';
  end if;
  update public.email_workflow_history set status = 'retry', detail = left(p_error, 500), updated_at = now() where id = h.id;
  -- the next try is on the next run, not straight away
  update public.email_workflow_people set tries = tries + 1, due_at = now() + interval '5 minutes', updated_at = now() where id = p.id and step_id = h.step_id;
  return 'retry';
end $$;

do $$ declare f text; begin
  for f in select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'email\_workflow\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;
notify pgrst, 'reload schema';
select 'DONE email workflows' as done, count(*) as tables from pg_tables where schemaname = 'public' and tablename like 'email\_workflow%';
