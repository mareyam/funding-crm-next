-- 1. Owners edit a funding by hand (edit_funding). 2. Mark Funded records the rep assigned to the deal (p_rep).
-- 3. Nurture: a third sequence, 'renewal'. Nothing existing is deleted; fundings are backed up first.

create schema if not exists backup;
create table if not exists backup.fundings_20261217c as select * from public.fundings;
alter table backup.fundings_20261217c enable row level security;

-- a rep is a member id, or "name:<Name>" for someone without a login (Jean, Jasmine...)
create or replace function private.rep_of(p_ws uuid, p_rep text, out rep_id uuid, out rep_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(trim(p_rep), '') = '' then rep_id := null; rep_name := null; return; end if;
  if p_rep like 'name:%' then
    rep_name := left(trim(substr(p_rep, 6)), 80);
    if rep_name = '' then raise exception 'Pick the rep.'; end if;
    select id into rep_id from public.members where workspace_id = p_ws and lower(name) = lower(rep_name) limit 1;
    return;
  end if;
  select id, name into rep_id, rep_name from public.members where workspace_id = p_ws and id::text = p_rep;
  if rep_id is null then raise exception 'Unknown rep.'; end if;
end $$;

-- Mark Funded, now with the assigned rep (p_rep). Left out = the deal owner, as before.
drop function if exists public.mark_funded(text, text, numeric, date, numeric, int, text, text, text);
create or replace function public.mark_funded(
  p_deal text, p_lender text, p_amount numeric, p_funded date, p_points numeric,
  p_term_count int, p_term_unit text, p_freq text, p_type text, p_rep text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d public.deals; me public.members; f public.fundings; lid uuid; lname text; ren date; tags jsonb; at timestamptz; k text; n int; c text;
  rid uuid; rname text;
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

  select r.rep_id, r.rep_name into rid, rname from private.rep_of(me.workspace_id, p_rep) r;
  if rname is null then select id, name into rid, rname from public.members where id = d.owner_id; end if;

  select id, name into lid, lname from public.lenders where workspace_id = me.workspace_id and code = p_lender;
  ren := private.renewal_date(p_funded, p_term_count, p_term_unit);
  at := (p_funded::text || ' 12:00 America/New_York')::timestamptz;
  k := private.funding_key(d.id, lid, p_lender, at);

  select * into f from public.fundings where workspace_id = me.workspace_id and match_key = k;
  if f.id is not null then
    update public.fundings set amount = p_amount, points = coalesce(p_points, 0),
      term_count = p_term_count, term_unit = p_term_unit, payment_freq = p_freq, funding_type = p_type,
      renewal_date = ren, renewal_moved_at = null, marked_by = me.id, marked_at = now(), source = 'manual',
      rep_id = case when p_rep is null then rep_id else rid end, rep_name = case when p_rep is null then rep_name else coalesce(rname, '') end
    where id = f.id returning * into f;
  else
    select count(*) into n from public.fundings where deal_id = d.id;
    c := case when n = 0 and not exists (select 1 from public.fundings where workspace_id = me.workspace_id and code = d.code) then d.code else d.code || '-F' || (n + 1) end;
    while exists (select 1 from public.fundings where workspace_id = me.workspace_id and code = c) loop n := n + 1; c := d.code || '-F' || (n + 1); end loop;
    insert into public.fundings (workspace_id, code, deal_id, lender_id, amount, points, funded_at,
      term_count, term_unit, payment_freq, funding_type, renewal_date, marked_by, marked_at, rep_id, rep_name, source, match_key, extra)
    values (me.workspace_id, c, d.id, lid, p_amount, coalesce(p_points, 0), at,
      p_term_count, p_term_unit, p_freq, p_type, ren, me.id, now(), rid, coalesce(rname, ''), 'manual', k,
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
    format('Marked funded by %s: %s $%s (%s), %s %s, paid %s. Rep: %s. Renewal eligible %s.', me.name, coalesce(lname, p_lender),
      to_char(p_amount, 'FM999,999,990'), case when p_type = 'renewal' then 'renewal' else 'new deal' end,
      p_term_count, p_term_unit, p_freq, coalesce(nullif(f.rep_name, ''), '—'), to_char(ren, 'Mon DD, YYYY')),
    me.id, jsonb_build_object('by', me.name, 'funding', to_jsonb(f) - 'extra'));

  return jsonb_build_object('ok', true, 'code', f.code, 'renewal_date', ren, 'funding_id', f.id, 'tags', tags, 'by', me.name,
    'rep', f.rep_id, 'rep_name', f.rep_name, 'commission', f.commission);
end $$;
revoke all on function public.mark_funded(text, text, numeric, date, numeric, int, text, text, text, text) from public, anon;
grant execute on function public.mark_funded(text, text, numeric, date, numeric, int, text, text, text, text) to authenticated;

-- Owners change a funding by hand. Only the fields sent change; every change is written to the deal history.
-- The funding becomes source 'manual', so the Funding Book sync never overwrites it.
create or replace function public.edit_funding(p_code text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me public.members; f public.fundings; o public.fundings; lid uuid; lname text; d date; k text; rid uuid; rname text; ch text[] := '{}';
  oldl text; at timestamptz;
begin
  select * into me from public.members where user_id = auth.uid() and active limit 1;
  if me.id is null or me.role <> 'owner' then raise exception 'Only an owner can edit a funding.' using errcode = '42501'; end if;
  select * into o from public.fundings where workspace_id = me.workspace_id and code = p_code;
  if o.id is null then raise exception 'Funding % not found.', p_code; end if;
  f := o;
  if p ? 'lender' then
    select id, name into lid, lname from public.lenders where workspace_id = me.workspace_id and code = p->>'lender';
    if lid is null then raise exception 'Unknown lender.'; end if;
    f.lender_id := lid; f.extra := coalesce(f.extra, '{}'::jsonb) - 'lender';
  end if;
  if p ? 'amount' then f.amount := (p->>'amount')::numeric; if coalesce(f.amount, 0) <= 0 then raise exception 'Funded amount must be more than 0.'; end if; end if;
  if p ? 'points' then f.points := (p->>'points')::numeric; if f.points is null or f.points < 0 or f.points > 100 then raise exception 'Points must be between 0 and 100.'; end if; end if;
  if p ? 'date' then
    d := (p->>'date')::date;
    if d is null or d > current_date + 1 then raise exception 'Pick the funded date (not in the future).'; end if;
    f.funded_at := (d::text || ' 12:00 America/New_York')::timestamptz;
  end if;
  if p ? 'term_count' then f.term_count := (p->>'term_count')::int; if coalesce(f.term_count, 0) < 1 then raise exception 'Enter the term.'; end if; end if;
  if p ? 'term_unit' then f.term_unit := p->>'term_unit'; if f.term_unit not in ('days','weeks','months') then raise exception 'Term unit must be days, weeks or months.'; end if; end if;
  if p ? 'freq' then f.payment_freq := p->>'freq'; if f.payment_freq not in ('daily','weekly') then raise exception 'Payment must be daily or weekly.'; end if; end if;
  if p ? 'type' then f.funding_type := p->>'type'; if f.funding_type not in ('new','renewal') then raise exception 'Pick New deal or Renewal.'; end if; end if;
  if p ? 'paid' then f.commission_paid := (p->>'paid')::boolean; end if;
  if p ? 'rep' then
    select r.rep_id, r.rep_name into rid, rname from private.rep_of(me.workspace_id, p->>'rep') r;
    f.rep_id := rid; f.rep_name := coalesce(rname, '');
  end if;
  if f.term_count is not null and f.term_unit is not null then
    f.renewal_date := private.renewal_date((f.funded_at at time zone 'America/New_York')::date, f.term_count, f.term_unit);
  end if;
  k := private.funding_key(f.deal_id, f.lender_id, coalesce(f.extra->>'lender', ''), f.funded_at);
  if exists (select 1 from public.fundings where workspace_id = me.workspace_id and match_key = k and id <> f.id) then
    raise exception 'This deal already has a funding from that lender on that date.';
  end if;

  select name into oldl from public.lenders where id = o.lender_id;
  select name into lname from public.lenders where id = f.lender_id;
  if f.lender_id is distinct from o.lender_id then ch := ch || format('lender %s → %s', coalesce(oldl, o.extra->>'lender', '—'), coalesce(lname, '—')); end if;
  if f.amount <> o.amount then ch := ch || format('amount $%s → $%s', to_char(o.amount, 'FM999,999,990.00'), to_char(f.amount, 'FM999,999,990.00')); end if;
  if f.points <> o.points then ch := ch || format('points %s → %s', o.points, f.points); end if;
  if f.funded_at <> o.funded_at then ch := ch || format('date %s → %s', (o.funded_at at time zone 'America/New_York')::date, (f.funded_at at time zone 'America/New_York')::date); end if;
  if f.term_count is distinct from o.term_count or f.term_unit is distinct from o.term_unit then ch := ch || format('term %s %s → %s %s', coalesce(o.term_count::text, '—'), coalesce(o.term_unit, ''), f.term_count, f.term_unit); end if;
  if f.payment_freq is distinct from o.payment_freq then ch := ch || format('payment %s → %s', coalesce(o.payment_freq, '—'), f.payment_freq); end if;
  if f.funding_type is distinct from o.funding_type then ch := ch || format('type %s → %s', coalesce(o.funding_type, '—'), f.funding_type); end if;
  if f.commission_paid <> o.commission_paid then ch := ch || format('commission paid %s → %s', case when o.commission_paid then 'yes' else 'no' end, case when f.commission_paid then 'yes' else 'no' end); end if;
  if f.rep_name is distinct from o.rep_name or f.rep_id is distinct from o.rep_id then ch := ch || format('rep %s → %s', coalesce(nullif(o.rep_name, ''), '—'), coalesce(nullif(f.rep_name, ''), '—')); end if;
  if array_length(ch, 1) is null then
    return jsonb_build_object('ok', true, 'changed', 0, 'code', f.code);
  end if;

  update public.fundings set lender_id = f.lender_id, amount = f.amount, points = f.points, funded_at = f.funded_at,
    term_count = f.term_count, term_unit = f.term_unit, payment_freq = f.payment_freq, funding_type = f.funding_type,
    commission_paid = f.commission_paid, rep_id = f.rep_id, rep_name = f.rep_name, renewal_date = f.renewal_date,
    renewal_moved_at = case when f.renewal_date is distinct from o.renewal_date then null else o.renewal_moved_at end,
    match_key = k, source = 'manual', extra = f.extra, updated_at = now()
  where id = f.id returning * into f;

  insert into public.activities (workspace_id, deal_id, kind, body, actor_id, extra)
  values (me.workspace_id, f.deal_id, 'Edit', format('Funding %s edited by %s: %s', f.code, me.name, array_to_string(ch, '; ')),
    me.id, jsonb_build_object('by', me.name, 'before', to_jsonb(o) - 'extra', 'after', to_jsonb(f) - 'extra'));

  return jsonb_build_object('ok', true, 'changed', array_length(ch, 1), 'code', f.code, 'renewal_date', f.renewal_date,
    'commission', f.commission, 'rep', f.rep_id, 'rep_name', f.rep_name, 'changes', to_jsonb(ch));
end $$;
revoke all on function public.edit_funding(text, jsonb) from public, anon;
grant execute on function public.edit_funding(text, jsonb) to authenticated;

-- 3. Nurture: Renewal follow-up sequence
alter table public.nurture_merchants drop constraint if exists nurture_merchants_sequence_check;
alter table public.nurture_merchants add constraint nurture_merchants_sequence_check check (sequence in ('offer','statements','renewal'));

select 'DONE funding edit + rep + renewal sequence' as done;
