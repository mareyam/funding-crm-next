-- Several fundings per deal (e.g. Glamour: Wide Merchant $5,000 + Bitty $8,000).
-- Each funding has its own lender, amount, points, commission (to the cent), date, term and rep.
-- match_key (deal + lender + funded date) stops re-syncs from making copies.
-- Nothing is deleted. Existing fundings keep their values and codes.

create schema if not exists backup;
create table if not exists backup.fundings_20261217b as table public.fundings;
alter table backup.fundings_20261217b enable row level security;

alter table public.fundings drop constraint if exists fundings_deal_id_key;
create index if not exists fundings_deal_idx on public.fundings(deal_id);
create unique index if not exists fundings_ws_code_key on public.fundings(workspace_id, code);

alter table public.fundings
  add column if not exists rep_id uuid references public.members(id) on delete set null,
  add column if not exists rep_name text not null default '',
  add column if not exists psf numeric(14,2),
  add column if not exists source text not null default 'manual' check (source in ('manual','sheet','client')),
  add column if not exists match_key text;
create unique index if not exists fundings_match_key on public.fundings(workspace_id, match_key) where match_key is not null;

-- commission to the cent (was rounded to whole dollars: $812.50 showed as $813)
alter table public.fundings drop column if exists commission;
alter table public.fundings add column commission numeric(14,2) generated always as (round(amount * points / 100, 2)) stored;

-- match key: deal + lender (id, else lowercased name) + funded day (New York)
create or replace function private.funding_key(p_deal uuid, p_lender uuid, p_lender_name text, p_at timestamptz) returns text
language sql immutable as $$
  select p_deal::text || '|' || coalesce(p_lender::text, lower(regexp_replace(coalesce(p_lender_name, ''), '[^A-Za-z0-9]+', '', 'g')))
    || '|' || to_char(p_at at time zone 'America/New_York', 'YYYY-MM-DD');
$$;
update public.fundings set match_key = private.funding_key(deal_id, lender_id, extra->>'lender', funded_at) where match_key is null;

-- rep: the deal owner at the time, unless set
update public.fundings f set rep_id = d.owner_id, rep_name = coalesce(m.name, '')
from public.deals d left join public.members m on m.id = d.owner_id
where d.id = f.deal_id and f.rep_id is null and f.rep_name = '';

-- Mark Funded now ADDS a funding. Same deal + lender + funded date = the same funding (updated, not copied).
create or replace function public.mark_funded(
  p_deal text, p_lender text, p_amount numeric, p_funded date, p_points numeric,
  p_term_count int, p_term_unit text, p_freq text, p_type text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d public.deals; me public.members; rep public.members; f public.fundings; lid uuid; lname text; ren date; tags jsonb; at timestamptz; k text; n int; c text;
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

  select id, name into lid, lname from public.lenders where workspace_id = me.workspace_id and code = p_lender;
  select * into rep from public.members where id = d.owner_id;
  ren := private.renewal_date(p_funded, p_term_count, p_term_unit);
  at := (p_funded::text || ' 12:00 America/New_York')::timestamptz;
  k := private.funding_key(d.id, lid, p_lender, at);

  select * into f from public.fundings where workspace_id = me.workspace_id and match_key = k;
  if f.id is not null then
    update public.fundings set amount = p_amount, points = coalesce(p_points, 0),
      term_count = p_term_count, term_unit = p_term_unit, payment_freq = p_freq, funding_type = p_type,
      renewal_date = ren, renewal_moved_at = null, marked_by = me.id, marked_at = now(), source = 'manual'
    where id = f.id returning * into f;
  else
    select count(*) into n from public.fundings where deal_id = d.id;
    c := case when n = 0 and not exists (select 1 from public.fundings where workspace_id = me.workspace_id and code = d.code) then d.code else d.code || '-F' || (n + 1) end;
    while exists (select 1 from public.fundings where workspace_id = me.workspace_id and code = c) loop n := n + 1; c := d.code || '-F' || (n + 1); end loop;
    insert into public.fundings (workspace_id, code, deal_id, lender_id, amount, points, funded_at,
      term_count, term_unit, payment_freq, funding_type, renewal_date, marked_by, marked_at, rep_id, rep_name, source, match_key, extra)
    values (me.workspace_id, c, d.id, lid, p_amount, coalesce(p_points, 0), at,
      p_term_count, p_term_unit, p_freq, p_type, ren, me.id, now(), rep.id, coalesce(rep.name, ''), 'manual', k,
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
    format('Marked funded by %s: %s $%s (%s), %s %s, paid %s. Renewal eligible %s.', me.name, coalesce(lname, p_lender),
      to_char(p_amount, 'FM999,999,990'), case when p_type = 'renewal' then 'renewal' else 'new deal' end,
      p_term_count, p_term_unit, p_freq, to_char(ren, 'Mon DD, YYYY')),
    me.id, jsonb_build_object('by', me.name, 'funding', to_jsonb(f) - 'extra'));

  return jsonb_build_object('ok', true, 'code', f.code, 'renewal_date', ren, 'funding_id', f.id, 'tags', tags, 'by', me.name,
    'rep', d.owner_id, 'commission', f.commission);
end $$;
revoke all on function public.mark_funded(text, text, numeric, date, numeric, int, text, text, text) from public, anon;
grant execute on function public.mark_funded(text, text, numeric, date, numeric, int, text, text, text) to authenticated;

-- Funding Book as a sheet source (read only; kind 'fundings')
alter table public.sheet_sources drop constraint if exists sheet_sources_kind_check;
alter table public.sheet_sources add constraint sheet_sources_kind_check check (kind in ('submissions','lenders','paused','fundings'));
