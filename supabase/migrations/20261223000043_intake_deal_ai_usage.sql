-- 1. intake_deal: Gmail and Jotform find or create a deal one at a time, so the same merchant arriving from
--    both at once gives one deal. Runs with the caller's own access (security invoker): no access rule changes.
-- 2. ai_usage: tokens, retries and failures of every AI call. Server only. No customer content is stored.
-- Adds only; no existing row, column or rule is changed. Safe to run twice.

create or replace function public.intake_keys(p_name text)
returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(k) filter (where length(k) >= 3), '{}') from (
    select regexp_replace(replace(lower(part), '&', ' and '),
      '\y(llc|l l c|inc|incorporated|corp|corporation|co|company|ltd|pc|pllc|the)\y|[^a-z0-9]', '', 'g') as k
    from regexp_split_to_table(coalesce(p_name, ''), '\y(?:d/?b/?a|doing business as)\y', 'i') as part) x
$$;

create or replace function public.intake_deal(p_ws uuid, p_row jsonb, p_since timestamptz)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  keys text[] := public.intake_keys(p_row->>'business') || public.intake_keys(p_row#>>'{extra,dba}');
  mail text := lower(trim(coalesce(p_row->>'contact_email', '')));
  found_id uuid;
  n bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('intake_deal:' || p_ws::text, 0));

  select d.id into found_id
    from public.deals d
    cross join lateral (select public.intake_keys(d.business) || public.intake_keys(d.extra->>'dba') as k) x
   where d.workspace_id = p_ws
     and ((d.created_at >= p_since and x.k && keys)
       or (mail <> '' and lower(d.contact_email) = mail
           and exists (select 1 from unnest(x.k) a, unnest(keys) b where strpos(a, b) > 0 or strpos(b, a) > 0)))
   order by (x.k && keys) desc, d.created_at desc limit 1;
  if found_id is not null then return jsonb_build_object('id', found_id, 'created', false); end if;

  select greatest(1000, coalesce(max(substr(code, 3)::bigint), 0)) into n
    from public.deals where workspace_id = p_ws and code ~ '^D-[0-9]{1,15}$';
  for i in 1..20 loop
    begin
      insert into public.deals (workspace_id, code, business, stage, owner_id, product, industry, state, city, amount, use_of_funds,
        source, source_raw, external_ref, contact_name, contact_email, contact_phone,
        monthly_revenue, avg_daily_balance, monthly_deposits, nsf_count, fico, tib_months, positions, created_at, extra)
      values (p_ws, 'D-' || (n + i), p_row->>'business', p_row->>'stage', (p_row->>'owner_id')::uuid, p_row->>'product',
        p_row->>'industry', p_row->>'state', p_row->>'city', (p_row->>'amount')::numeric, p_row->>'use_of_funds',
        p_row->>'source', p_row->>'source_raw', p_row->>'external_ref', p_row->>'contact_name', p_row->>'contact_email', p_row->>'contact_phone',
        (p_row->>'monthly_revenue')::numeric, (p_row->>'avg_daily_balance')::numeric, (p_row->>'monthly_deposits')::int,
        (p_row->>'nsf_count')::int, (p_row->>'fico')::int, (p_row->>'tib_months')::int, (p_row->>'positions')::int,
        (p_row->>'created_at')::timestamptz, coalesce(p_row->'extra', '{}'::jsonb))
      returning id into found_id;
      return jsonb_build_object('id', found_id, 'created', true);
    exception when unique_violation then null; -- someone added a deal by hand with this number: take the next one
    end;
  end loop;
  raise exception 'could not find a free deal number';
end $$;

revoke all on function public.intake_keys(text) from public, anon;
revoke all on function public.intake_deal(uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.intake_keys(text) to authenticated, service_role;
grant execute on function public.intake_deal(uuid, jsonb, timestamptz) to authenticated, service_role;

create table if not exists public.ai_usage (
  id            bigserial primary key,
  at            timestamptz not null default now(),
  tier          text not null,             -- docs / light
  model         text not null,
  part          text not null default '',  -- whole, piece 2/5, combine
  attempt       int not null default 1,
  files         int not null default 0,
  max_tokens    int not null,
  input_tokens  int,
  output_tokens int,
  stop_reason   text,
  outcome       text not null,             -- ok, too_long, timeout, bad_reply, refused, rate_limited, not_configured, api_error
  error         text,
  ms            int not null default 0
);
create index if not exists ai_usage_at_idx on public.ai_usage(at desc);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
grant select, insert on public.ai_usage to service_role;
grant usage on sequence public.ai_usage_id_seq to service_role;
