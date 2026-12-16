-- Funded deals + renewals.
-- * members.can_fund: who may mark a deal funded (checked in the database, not only in the page).
-- * fundings: term, payment frequency, New/Renewal, renewal date (50% of term), who marked it and when.
-- * mark_funded(): the only way the page records a funding. Checks permission, saves the funding,
--   moves the deal to Funded, locks the stage, adds the Renewals tag, logs it.
-- * Guards on deals: a user without can_fund cannot move a deal into Funded; automations
--   (Sheets, Gmail, Jotform: no logged-in user) cannot move a locked Funded/Renewals deal backwards.
-- * sheet_sources.mapping.paused: a paused tab is skipped by the sheet sync (November).
-- Nothing is deleted. Existing rows keep their values.

-- 1. backup of the rows this touches
create schema if not exists backup;
create table if not exists backup.deals_20261217 as table public.deals;
create table if not exists backup.fundings_20261217 as table public.fundings;
create table if not exists backup.members_20261217 as table public.members;
create table if not exists backup.tasks_20261217 as table public.tasks;
create table if not exists backup.sheet_sources_20261217 as table public.sheet_sources;
revoke all on all tables in schema backup from anon, authenticated;

-- 2. new columns
alter table public.members add column if not exists can_fund boolean not null default false;
alter table public.fundings
  add column if not exists term_count int check (term_count is null or term_count between 1 and 2000),
  add column if not exists term_unit text check (term_unit is null or term_unit in ('days','weeks','months')),
  add column if not exists payment_freq text check (payment_freq is null or payment_freq in ('daily','weekly')),
  add column if not exists funding_type text check (funding_type is null or funding_type in ('new','renewal')),
  add column if not exists renewal_date date,
  add column if not exists renewal_moved_at timestamptz,
  add column if not exists marked_by uuid references public.members(id) on delete set null,
  add column if not exists marked_at timestamptz;

-- 3. helpers
create or replace function private.can_fund(p_ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m where m.user_id = auth.uid() and m.workspace_id = p_ws and m.active and m.can_fund);
$$;

-- daily terms count business days (Mon-Fri), like MCA payments
create or replace function private.add_business_days(p_day date, p_n int) returns date
language plpgsql immutable as $$
declare d date := p_day; left_ int := greatest(p_n, 0);
begin
  while left_ > 0 loop
    d := d + 1;
    if extract(isodow from d) < 6 then left_ := left_ - 1; end if;
  end loop;
  return d;
end $$;

create or replace function private.renewal_date(p_funded date, p_count int, p_unit text) returns date
language sql immutable as $$
  select case p_unit
    when 'days' then private.add_business_days(p_funded, ceil(p_count / 2.0)::int)
    when 'weeks' then p_funded + ceil(p_count * 7 / 2.0)::int
    when 'months' then (p_funded + (p_count * interval '1 month') / 2)::date
  end;
$$;

-- 4. guard on deals
create or replace function private.deal_stage_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.stage is distinct from old.stage then
    -- automations (no logged-in user) never move a locked Funded/Renewals deal backwards
    if auth.uid() is null and old.stage in ('FND','RNW') and coalesce(old.extra->>'stageLock','') = 'true'
       and new.stage not in ('FND','RNW') then
      new.stage := old.stage;
    end if;
  end if;
  -- only people allowed to fund can move a deal into Funded
  if new.stage = 'FND' and (tg_op = 'INSERT' or old.stage is distinct from 'FND')
     and auth.uid() is not null and not private.can_fund(new.workspace_id) then
    raise exception 'Only Maryam, Patrick, Christine or the owner can mark a deal as Funded.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists deals_stage_guard on public.deals;
create trigger deals_stage_guard before insert or update of stage on public.deals
  for each row execute function private.deal_stage_guard();

-- 5. guard on fundings (logged-in users without can_fund cannot add or change a funding)
create or replace function private.funding_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not private.can_fund(new.workspace_id) and (tg_op = 'INSERT'
     or new.amount is distinct from old.amount or new.points is distinct from old.points
     or new.funded_at is distinct from old.funded_at or new.lender_id is distinct from old.lender_id) then
    raise exception 'Only Maryam, Patrick, Christine or the owner can record a funding.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists fundings_guard on public.fundings;
create trigger fundings_guard before insert or update on public.fundings
  for each row execute function private.funding_guard();

-- 6. mark_funded: called by the page (as the logged-in user)
create or replace function public.mark_funded(
  p_deal text, p_lender text, p_amount numeric, p_funded date, p_points numeric,
  p_term_count int, p_term_unit text, p_freq text, p_type text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d public.deals; me public.members; f public.fundings; lid uuid; ren date; prev jsonb; tags jsonb;
begin
  select * into me from public.members where user_id = auth.uid() and active limit 1;
  if me.id is null then raise exception 'Please log in again.' using errcode = '42501'; end if;
  select * into d from public.deals where workspace_id = me.workspace_id and code = p_deal;
  if d.id is null then raise exception 'Deal % not found.', p_deal; end if;
  if not me.can_fund then raise exception 'Only Maryam, Patrick, Christine or the owner can mark a deal as Funded.' using errcode = '42501'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Funded amount must be more than 0.'; end if;
  if p_funded is null or p_funded > current_date + 1 then raise exception 'Pick the funded date (not in the future).'; end if;
  if coalesce(p_points, 0) < 0 or p_points > 100 then raise exception 'Points must be between 0 and 100.'; end if;
  if coalesce(p_term_count, 0) < 1 then raise exception 'Enter the term.'; end if;
  if p_term_unit not in ('days','weeks','months') then raise exception 'Term unit must be days, weeks or months.'; end if;
  if p_freq not in ('daily','weekly') then raise exception 'Payment must be daily or weekly.'; end if;
  if p_type not in ('new','renewal') then raise exception 'Pick New deal or Renewal.'; end if;

  select id into lid from public.lenders where workspace_id = me.workspace_id and code = p_lender;
  ren := private.renewal_date(p_funded, p_term_count, p_term_unit);

  select * into f from public.fundings where deal_id = d.id;
  if f.id is not null then
    -- keep the earlier funding in the history
    prev := to_jsonb(f) - 'extra';
    update public.fundings set lender_id = lid, amount = p_amount, points = coalesce(p_points, 0),
      funded_at = (p_funded::text || ' 12:00 America/New_York')::timestamptz, commission_paid = false,
      term_count = p_term_count, term_unit = p_term_unit, payment_freq = p_freq, funding_type = p_type,
      renewal_date = ren, renewal_moved_at = null, marked_by = me.id, marked_at = now(),
      extra = (coalesce(extra, '{}'::jsonb) - 'lender')
              || jsonb_build_object('history', coalesce(extra->'history', '[]'::jsonb) || jsonb_build_array(prev))
              || case when lid is null then jsonb_build_object('lender', p_lender) else '{}'::jsonb end
    where id = f.id returning * into f;
  else
    insert into public.fundings (workspace_id, code, deal_id, lender_id, amount, points, funded_at,
      term_count, term_unit, payment_freq, funding_type, renewal_date, marked_by, marked_at, extra)
    values (me.workspace_id, d.code, d.id, lid, p_amount, coalesce(p_points, 0), (p_funded::text || ' 12:00 America/New_York')::timestamptz,
      p_term_count, p_term_unit, p_freq, p_type, ren, me.id, now(),
      case when lid is null then jsonb_build_object('lender', p_lender) else '{}'::jsonb end)
    returning * into f;
  end if;

  tags := coalesce(d.extra->'tags', '[]'::jsonb);
  if p_type = 'renewal' and not tags ? 'Renewals' then tags := tags || '["Renewals"]'::jsonb; end if;
  update public.deals set stage = 'FND',
    extra = coalesce(extra, '{}'::jsonb) || jsonb_build_object('stageLock', true, 'tags', tags)
  where id = d.id;

  insert into public.activities (workspace_id, deal_id, kind, body, actor_id, extra)
  values (me.workspace_id, d.id, 'Funded',
    format('Marked funded by %s: $%s (%s), %s %s, paid %s. Renewal eligible %s.', me.name,
      to_char(p_amount, 'FM999,999,990'), case when p_type = 'renewal' then 'renewal' else 'new deal' end,
      p_term_count, p_term_unit, p_freq, to_char(ren, 'Mon DD, YYYY')),
    me.id, jsonb_build_object('by', me.name, 'funding', to_jsonb(f) - 'extra'));

  return jsonb_build_object('ok', true, 'renewal_date', ren, 'funding_id', f.id, 'tags', tags, 'by', me.name, 'history', coalesce(f.extra->'history', '[]'::jsonb));
end $$;
revoke all on function public.mark_funded(text, text, numeric, date, numeric, int, text, text, text) from public, anon;
grant execute on function public.mark_funded(text, text, numeric, date, numeric, int, text, text, text) to authenticated;

-- 7. who may fund: owners, Patrick, Maryam, Christine
update public.members set can_fund = true
where role = 'owner' or name ilike 'patrick%' or name ilike 'maryam%' or name ilike 'miriam%' or name ilike 'christine%'
   or email ilike 'patrick@%' or email ilike 'christine@%';

-- 8. pause the November tab (December stays the only active one)
update public.sheet_sources set mapping = mapping || '{"paused": true}'::jsonb where sheet_name ilike 'November%';
