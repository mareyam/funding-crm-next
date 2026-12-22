-- Permissions: 6 roles (user, 12/23). No record is deleted or changed; only who can see and do what.
--   global_admin  everything; the only role that can delete, export, edit fundings and change roles
--   admin         all deals, lenders, automations, settings. No delete, export, commissions or PSF
--   manager       all deals, assign leads and deals. No delete, export, settings, commissions
--   rep           only their own leads and deals
--   processor     all deals (submit, log answers, upload). No assigning, delete, commissions
--   accounting    funded deals, commissions and PSF, read only
--   viewer        read only, no commissions
-- members.role stays: 'owner' for global_admin and admin, 'agent' for the rest, so existing owner checks keep working.
-- Work done by the server itself (Gmail, Jotform, sheets) is not affected.

begin;

-- ---------- 1. the role on each person ----------
alter table public.members add column if not exists access text not null default 'rep'
  check (access in ('global_admin','admin','manager','rep','processor','accounting','viewer'));

update public.members set access = case
  when lower(email) in ('info@allstatefundpros.com', 'christine@allstatefundpros.com') then 'global_admin'
  when lower(email) = 'maryam@allstatefundpros.com' then 'admin'
  when lower(email) = 'patrick@allstatefundpros.com' then 'manager'
  when lower(email) = 'maryaam2209@gmail.com' then 'viewer'
  else 'rep' end;
update public.members set role = case when access in ('global_admin','admin') then 'owner' else 'agent' end;

do $$ begin
  if exists (select 1 from public.workspaces) and not exists (select 1 from public.members where access = 'global_admin' and active and user_id is not null) then
    raise exception 'No Global Admin login found: nothing was changed.';
  end if;
end $$;

-- ---------- 2. helpers ----------
create or replace function private.my_access(ws uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.access from public.members m where m.workspace_id = ws and m.user_id = (select auth.uid()) and m.active limit 1
$$;
create or replace function private.is_global(ws uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.my_access(ws) = 'global_admin', false) $$;
create or replace function private.can_money(ws uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.my_access(ws) in ('global_admin','accounting'), false) $$;
create or replace function private.can_write(ws uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.my_access(ws) not in ('accounting','viewer'), false) $$;
create or replace function private.sees_all(ws uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.my_access(ws) in ('global_admin','admin','manager','processor','viewer'), false) $$;
create or replace function private.edits_all(ws uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.my_access(ws) in ('global_admin','admin','manager','processor'), false) $$;
create or replace function private.can_assign(ws uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(private.my_access(ws) in ('global_admin','admin','manager'), false) $$;

-- may this person see a deal (given its row)
create or replace function private.can_read_deal_row(ws uuid, deal uuid, owner uuid, stage text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case private.my_access(ws)
    when 'rep' then coalesce(owner = private.my_member_id(ws), false)
    when 'accounting' then stage in ('FND','RNW') or exists (select 1 from public.fundings f where f.deal_id = deal)
    else private.sees_all(ws) end
$$;
create or replace function private.can_read_deal(deal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.deals d where d.id = deal and private.can_read_deal_row(d.workspace_id, d.id, d.owner_id, d.stage))
$$;
create or replace function private.can_read_deal_code(ws uuid, p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.deals d where d.workspace_id = ws and d.code = p_code and private.can_read_deal_row(d.workspace_id, d.id, d.owner_id, d.stage))
$$;
-- may this person change a deal / lead (these names are used by the existing write policies)
create or replace function private.can_see_deal(deal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.deals d where d.id = deal
    and (private.edits_all(d.workspace_id) or (private.can_write(d.workspace_id) and d.owner_id = private.my_member_id(d.workspace_id))))
$$;
create or replace function private.can_see_lead(lead uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.leads l where l.id = lead
    and (private.edits_all(l.workspace_id) or (private.can_write(l.workspace_id) and l.owner_id = private.my_member_id(l.workspace_id))))
$$;
create or replace function private.can_see_deal_code(p_ws uuid, p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.deals d where d.workspace_id = p_ws and d.code = p_code
    and (private.edits_all(p_ws) or (private.can_write(p_ws) and d.owner_id = private.my_member_id(p_ws))))
$$;
create or replace function private.can_see_merchant(m uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.merchants x where x.id = m and private.edits_all(x.workspace_id))
      or exists (select 1 from public.deals d where d.merchant_id = m and private.can_see_deal(d.id))
      or exists (select 1 from public.leads l where l.merchant_id = m and private.can_see_lead(l.id))
$$;
create or replace function private.can_see_contact(c public.contacts) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.edits_all(c.workspace_id)
      or (private.is_member(c.workspace_id) and c.kind <> 'merchant')
      or exists (select 1 from public.deals d
                  where d.workspace_id = c.workspace_id and d.owner_id = private.my_member_id(c.workspace_id)
                    and ((c.email <> '' and lower(d.contact_email) = lower(c.email))
                      or (c.company <> '' and lower(d.business) = lower(c.company))
                      or (c.name <> '' and lower(d.business) = lower(c.name))))
$$;
create or replace function private.can_read_doc_path(path text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare parts text[] := string_to_array(path, '/'); d uuid;
begin
  if array_length(parts, 1) < 3 then return false; end if;
  begin d := parts[2]::uuid; exception when others then return false; end;
  return exists (select 1 from public.deals x where x.id = d and x.workspace_id::text = parts[1]) and private.can_read_deal(d);
end $$;
grant execute on function private.my_access(uuid), private.is_global(uuid), private.can_money(uuid), private.can_write(uuid), private.sees_all(uuid),
  private.edits_all(uuid), private.can_assign(uuid), private.can_read_deal_row(uuid, uuid, uuid, text), private.can_read_deal_code(uuid, text) to authenticated;

-- ---------- 3. delete = Global Admin only; read-only roles change nothing ----------
-- Restrictive policies: they only ever take away, on top of the existing rules.
do $$ declare t text; begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid and a.attname = 'workspace_id' and not a.attisdropped
            where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity and c.relname <> 'notifications' loop
    execute format('drop policy if exists acc_del on public.%I', t);
    execute format('create policy acc_del on public.%I as restrictive for delete to authenticated using (private.is_global(workspace_id))', t);
    execute format('drop policy if exists acc_del_global on public.%I', t);
    execute format('create policy acc_del_global on public.%I for delete to authenticated using (private.is_global(workspace_id))', t);
    if t in ('audit_log', 'members') then continue; end if;
    execute format('drop policy if exists acc_ins on public.%I', t);
    execute format('drop policy if exists acc_upd on public.%I', t);
    execute format('create policy acc_ins on public.%I as restrictive for insert to authenticated with check (private.can_write(workspace_id))', t);
    execute format('create policy acc_upd on public.%I as restrictive for update to authenticated using (private.can_write(workspace_id)) with check (private.can_write(workspace_id))', t);
  end loop;
end $$;
drop policy if exists acc_ins on public.members;
drop policy if exists acc_upd on public.members;
create policy acc_ins on public.members as restrictive for insert to authenticated with check (private.is_global(workspace_id));
create policy acc_upd on public.members as restrictive for update to authenticated using (private.is_global(workspace_id)) with check (private.is_global(workspace_id));
drop policy if exists acc_docs_del on storage.objects;
create policy acc_docs_del on storage.objects as restrictive for delete to authenticated
  using (bucket_id not in ('deal-documents', 'backups') or private.is_global(((string_to_array(name, '/'))[1])::uuid));
-- backups hold everything, so only a Global Admin may download them
drop policy if exists acc_backups_read on storage.objects;
create policy acc_backups_read on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'backups' or private.is_global(((string_to_array(name, '/'))[1])::uuid));

-- ---------- 4. who sees and edits which deals and leads ----------
drop policy if exists acc_read on public.deals;
create policy acc_read on public.deals as restrictive for select to authenticated using (private.can_read_deal_row(workspace_id, id, owner_id, stage));
do $$ declare t text; begin
  foreach t in array array['deals','leads'] loop
    execute format('drop policy if exists %I on public.%I', t||'_ins_role', t);
    execute format('drop policy if exists %I on public.%I', t||'_upd_role', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (private.edits_all(workspace_id))', t||'_ins_role', t);
    execute format('create policy %I on public.%I for update to authenticated using (private.edits_all(workspace_id)) with check (private.edits_all(workspace_id))', t||'_upd_role', t);
  end loop;
end $$;
drop policy if exists leads_read_role on public.leads;
create policy leads_read_role on public.leads for select to authenticated using (private.sees_all(workspace_id));

drop policy if exists acc_read on public.contacts;
create policy acc_read on public.contacts as restrictive for select to authenticated using (private.sees_all(workspace_id) or private.can_see_contact(contacts));
drop policy if exists acc_read on public.merchants;
create policy acc_read on public.merchants as restrictive for select to authenticated using (private.sees_all(workspace_id) or private.can_see_merchant(id));
drop policy if exists acc_read on public.deal_notes;
create policy acc_read on public.deal_notes as restrictive for select to authenticated using (private.can_read_deal_code(workspace_id, deal_code));
drop policy if exists acc_read on public.jotform_submissions;
create policy acc_read on public.jotform_submissions as restrictive for select to authenticated using (private.sees_all(workspace_id) or (deal_id is not null and private.can_read_deal(deal_id)));
drop policy if exists acc_read on public.job_items;
create policy acc_read on public.job_items as restrictive for select to authenticated using (private.sees_all(workspace_id));
drop policy if exists acc_read on public.dialer_sessions;
create policy acc_read on public.dialer_sessions as restrictive for select to authenticated using (private.sees_all(workspace_id) or started_by = private.my_member_id(workspace_id));
drop policy if exists acc_read on public.dialer_lists;
create policy acc_read on public.dialer_lists as restrictive for select to authenticated using (private.sees_all(workspace_id) or private.my_member_id(workspace_id) in (created_by, assigned_to));
drop policy if exists acc_read on public.dialer_list_items;
create policy acc_read on public.dialer_list_items as restrictive for select to authenticated using (exists (select 1 from public.dialer_lists l where l.id = list_id));

-- only Global Admin, Admin and Sales Manager may hand a deal or lead to someone else
create or replace function private.assign_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and new.owner_id is distinct from old.owner_id and not private.can_assign(new.workspace_id) then
    raise exception 'Your role cannot assign deals or leads to someone else.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists deals_assign_guard on public.deals;
create trigger deals_assign_guard before update of owner_id on public.deals for each row execute function private.assign_guard();
drop trigger if exists leads_assign_guard on public.leads;
create trigger leads_assign_guard before update of owner_id on public.leads for each row execute function private.assign_guard();

-- ---------- 5. commissions and PSF: Global Admin and Accounting only ----------
drop policy if exists acc_read on public.fundings;
create policy acc_read on public.fundings as restrictive for select to authenticated using (private.can_money(workspace_id));
drop policy if exists acc_read on public.activities;
create policy acc_read on public.activities as restrictive for select to authenticated
  using (private.can_money(workspace_id) or not (coalesce(extra, '{}'::jsonb) ?| array['funding','before','after']));

-- the same rows for everyone else, without points, commission, commission paid and PSF
create or replace view public.fundings_team as
  select f.id, f.workspace_id, f.deal_id, f.lender_id, f.offer_id, f.amount, null::numeric as points, f.funded_at, false as commission_paid, f.created_at, f.updated_at, f.code,
    coalesce(f.extra, '{}'::jsonb) - 'history' as extra, f.term_count, f.term_unit, f.payment_freq, f.funding_type, f.renewal_date, f.renewal_moved_at, f.marked_by, f.marked_at,
    f.rep_id, f.rep_name, null::numeric as psf, f.source, f.match_key, null::numeric as commission
  from public.fundings f where private.can_read_deal(f.deal_id);
create or replace view public.activities_team as
  select a.id, a.workspace_id, a.deal_id, a.lead_id, a.kind,
    case when a.extra ? 'before' then split_part(a.body, ':', 1) else a.body end as body,
    a.actor_id, a.occurred_at, a.created_at, a.code, coalesce(a.extra, '{}'::jsonb) - 'funding' - 'before' - 'after' as extra
  from public.activities a
  where (a.deal_id is not null and private.can_read_deal(a.deal_id)) or (a.lead_id is not null and private.can_see_lead(a.lead_id));
revoke all on public.fundings_team, public.activities_team from public, anon, authenticated;
grant select on public.fundings_team, public.activities_team to authenticated, service_role;

-- marking funded: the same people as today plus every Global Admin, never a read-only role. Editing a funding: Global Admin only.
create or replace function private.can_fund(p_ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m where m.user_id = auth.uid() and m.workspace_id = p_ws and m.active and (m.access = 'global_admin' or (m.can_fund and m.access not in ('accounting','viewer'))));
$$;
do $$ declare f text; g text; begin
  select pg_get_functiondef(p.oid) into f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'mark_funded';
  g := replace(f, 'if not me.can_fund then', 'if not private.can_fund(me.workspace_id) then');
  if g = f then raise exception 'mark_funded was not as expected: nothing was changed.'; end if;
  execute g;
  select pg_get_functiondef(p.oid) into f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'edit_funding';
  g := replace(replace(f, 'me.role <> ''owner''', 'me.access <> ''global_admin'''), 'Only an owner can edit a funding.', 'Only a Global Admin can edit a funding.');
  if g = f then raise exception 'edit_funding was not as expected: nothing was changed.'; end if;
  execute g;
end $$;

-- ---------- 6. who did what, and when ----------
create table if not exists public.change_log (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  at timestamptz not null default now(),
  actor_id uuid references public.members(id) on delete set null,   -- empty = the system (Gmail, Jotform, sheets)
  kind text not null check (kind in ('role','stage','owner','note','submission')),
  deal_code text,
  detail text not null
);
create index if not exists change_log_time on public.change_log(workspace_id, at desc);
alter table public.change_log enable row level security;
revoke all on public.change_log from public, anon, authenticated;
grant select on public.change_log to authenticated;
grant all on public.change_log to service_role;
drop policy if exists change_log_read on public.change_log;
create policy change_log_read on public.change_log for select to authenticated using (private.is_global(workspace_id));

create or replace function private.log_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare who uuid; code text; ln text;
begin
  select id into who from public.members where user_id = auth.uid() and workspace_id = new.workspace_id limit 1;
  if tg_table_name = 'deals' then
    if new.stage is distinct from old.stage then
      insert into public.change_log(workspace_id, actor_id, kind, deal_code, detail) values (new.workspace_id, who, 'stage', new.code,
        coalesce((select name from public.pipeline_stages where workspace_id = new.workspace_id and key = old.stage), old.stage) || ' → ' ||
        coalesce((select name from public.pipeline_stages where workspace_id = new.workspace_id and key = new.stage), new.stage));
    end if;
    if new.owner_id is distinct from old.owner_id then
      insert into public.change_log(workspace_id, actor_id, kind, deal_code, detail) values (new.workspace_id, who, 'owner', new.code,
        coalesce((select name from public.members where id = old.owner_id), 'nobody') || ' → ' || coalesce((select name from public.members where id = new.owner_id), 'nobody'));
    end if;
  elsif tg_table_name = 'deal_notes' then
    insert into public.change_log(workspace_id, actor_id, kind, deal_code, detail) values (new.workspace_id, coalesce(who, new.author_id), 'note', new.deal_code, left(new.body, 200));
  elsif tg_table_name = 'activities' then
    if new.kind in ('Note','Call','SMS','Meeting') and new.deal_id is not null then
      select d.code into code from public.deals d where d.id = new.deal_id;
      insert into public.change_log(workspace_id, actor_id, kind, deal_code, detail) values (new.workspace_id, coalesce(who, new.actor_id), 'note', code, new.kind || ': ' || left(new.body, 200));
    end if;
  elsif tg_table_name = 'submissions' then
    if tg_op = 'UPDATE' and new.status is not distinct from old.status then return null; end if;
    select d.code into code from public.deals d where d.id = new.deal_id;
    select l.name into ln from public.lenders l where l.id = new.lender_id;
    insert into public.change_log(workspace_id, actor_id, kind, deal_code, detail) values (new.workspace_id, who, 'submission', code,
      coalesce(ln, 'Lender') || ': ' || case when tg_op = 'UPDATE' then old.status || ' → ' else '' end || new.status);
  elsif tg_table_name = 'members' then
    if new.access is distinct from old.access then
      insert into public.change_log(workspace_id, actor_id, kind, detail) values (new.workspace_id, who, 'role', new.name || ': ' || old.access || ' → ' || new.access);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists deals_log on public.deals;
create trigger deals_log after update of stage, owner_id on public.deals for each row execute function private.log_change();
drop trigger if exists deal_notes_log on public.deal_notes;
create trigger deal_notes_log after insert on public.deal_notes for each row execute function private.log_change();
drop trigger if exists activities_log on public.activities;
create trigger activities_log after insert on public.activities for each row execute function private.log_change();
drop trigger if exists submissions_log on public.submissions;
create trigger submissions_log after insert or update of status on public.submissions for each row execute function private.log_change();

-- ---------- 7. changing roles ----------
create or replace function private.member_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    -- the very first person of a new workspace is its Global Admin; everyone who joins later starts as a Sales Rep
    if new.role = 'owner' and not exists (select 1 from public.members where workspace_id = new.workspace_id and access = 'global_admin') then new.access := 'global_admin'; end if;
    if auth.uid() is not null and new.access <> 'rep' and not private.is_global(new.workspace_id) then raise exception 'Only a Global Admin can change roles.' using errcode = '42501'; end if;
  else
    if auth.uid() is not null and (new.access, new.role, new.can_fund) is distinct from (old.access, old.role, old.can_fund) and not private.is_global(new.workspace_id) then
      raise exception 'Only a Global Admin can change roles.' using errcode = '42501';
    end if;
    if old.access = 'global_admin' and (new.access <> 'global_admin' or not new.active) then
      perform pg_advisory_xact_lock(hashtext('funding_crm_roles'));
      if not exists (select 1 from public.members where workspace_id = new.workspace_id and access = 'global_admin' and active and user_id is not null and id <> new.id) then
        raise exception 'There must always be at least one Global Admin.';
      end if;
    end if;
  end if;
  new.role := case when new.access in ('global_admin','admin') then 'owner' else 'agent' end;
  return new;
end $$;
drop trigger if exists members_guard on public.members;
create trigger members_guard before insert or update on public.members for each row execute function private.member_guard();
drop trigger if exists members_log on public.members;
create trigger members_log after update of access on public.members for each row execute function private.log_change();

create or replace function public.set_member_access(p_member uuid, p_access text) returns void
language plpgsql security definer set search_path = '' as $$
declare ws uuid;
begin
  select workspace_id into ws from public.members where id = p_member;
  if ws is null or not private.is_global(ws) then raise exception 'Only a Global Admin can change roles.' using errcode = '42501'; end if;
  update public.members set access = p_access where id = p_member;
end $$;
revoke all on function public.set_member_access(uuid, text) from public, anon;
grant execute on function public.set_member_access(uuid, text) to authenticated;

commit;

select name, email, access, role, can_fund, active from public.members order by access, name;
