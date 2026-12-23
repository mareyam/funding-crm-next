-- The 9 nurture sequences as campaigns on Marketing (user, 12/23). A campaign is an email workflow with its own people.
-- Adds two fields and changes one function (nobody gets the same sequence twice, from Nurture and from a campaign).
-- No record is deleted or changed. Safe to run twice. Sends nothing.
-- Run 20261224000050_workflow_workdays.sql first.
begin;

alter table public.email_workflows add column if not exists campaign text;                -- which of the 9 sequences
alter table public.email_workflow_people add column if not exists start_stage text;       -- the deal's stage when they were added: a move stops the emails
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'email_workflows_campaign_check') then
    alter table public.email_workflows add constraint email_workflows_campaign_check check (campaign is null or (folder is null and campaign in
      ('offer','statements','stage_docs','stage_ona','stage_review','stage_accepted','stage_funded','renewal','lender_outreach')));
  end if;
end $$;

-- Same as in 20261224000050, except for the check that starts with "the same sequence can run".
create or replace function public.email_workflow_claim(p_ws uuid, p_limit integer) returns table(history_id uuid, person_id uuid, email text, name text, subject text, body text)
language plpgsql set search_path = '' as $$
#variable_conflict use_column
declare p public.email_workflow_people; s public.email_workflow_steps; hid uuid; why text; given integer := 0; guard integer; seq text; is_campaign boolean;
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
    -- the same sequence can run in its Nurture folder and in campaigns: nobody starts it a second time within 30 days
    select coalesce(w.folder, w.campaign), w.campaign is not null into seq, is_campaign from public.email_workflows w where w.id = p.workflow_id;
    if seq is not null and not exists (select 1 from public.email_workflow_history h where h.person_id = p.id and h.kind = 'email' and h.status in ('sending','sent')) then
      -- two runs at once: one address is decided by one run, the other tries again next time
      if not pg_try_advisory_xact_lock(hashtextextended(p_ws::text || p.email, 0)) then continue; end if;
      if exists (select 1 from public.email_workflow_people q join public.email_workflows o on o.id = q.workflow_id join public.email_workflow_history h on h.person_id = q.id
          where q.workspace_id = p_ws and q.email = p.email and q.id <> p.id and coalesce(o.folder, o.campaign) = seq and (is_campaign or o.campaign is not null)
            and h.kind = 'email' and h.status in ('sending','sent') and h.at > now() - interval '30 days') then
        perform public.email_workflow_stop(p_ws, array[p.id], 'stopped', 'Already got this sequence from another workflow', null); continue;
      end if;
    end if;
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

revoke all on function public.email_workflow_claim(uuid, integer) from public, anon, authenticated;
grant execute on function public.email_workflow_claim(uuid, integer) to service_role;

commit;
notify pgrst, 'reload schema';
select 'DONE marketing campaigns' as done;
