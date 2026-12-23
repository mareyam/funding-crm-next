-- PSF on each funding: typed in Mark Funded / Edit funding, or read from the team's "PSF | BUSINESS NAME" emails.
-- Who may see PSF does not change (Global Admin and Accounting). Safe to run while the old site version is live:
-- the new Mark Funded box is optional, so the old form keeps working.

-- 1. PSF emails: one row per email, so an amount is used only once. Waiting = signed before the deal was marked funded.
create table if not exists public.psf_emails (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  message_id text not null,
  deal_id uuid references public.deals(id) on delete cascade,
  funding_id uuid references public.fundings(id) on delete set null,
  business text not null default '',
  amount numeric(14,2),
  sent_at timestamptz not null,
  status text not null check (status in ('waiting','used','review','canceled','duplicate','expired')),
  why text not null default '',
  created_at timestamptz not null default now(),
  unique (workspace_id, message_id)
);
create index if not exists psf_emails_deal on public.psf_emails(deal_id);
create index if not exists psf_emails_funding on public.psf_emails(funding_id);
create index if not exists psf_emails_waiting on public.psf_emails(workspace_id) where status = 'waiting';
alter table public.psf_emails enable row level security;
revoke all on public.psf_emails from public, anon, authenticated;
grant select on public.psf_emails to authenticated;
grant all on public.psf_emails to service_role;
drop policy if exists psf_emails_read on public.psf_emails;
create policy psf_emails_read on public.psf_emails for select to authenticated using (private.can_money(workspace_id));

-- 2. Mark Funded and Edit funding take a PSF. The live functions are changed in place, so everything else in them stays as it is.
do $$ declare f text; g text; r text[];
begin
  select pg_get_functiondef(p.oid) into f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'mark_funded';
  if f !~ 'p_psf' then
    foreach r slice 1 in array array[
      ['p_rep text DEFAULT NULL::text)', 'p_rep text DEFAULT NULL::text, p_psf numeric DEFAULT NULL::numeric)'],
      ['  if coalesce(p_term_count, 0) < 1 then', E'  if p_psf < 0 or p_psf > p_amount then raise exception ''PSF must be between 0 and the funded amount.''; end if;\n  if coalesce(p_term_count, 0) < 1 then'],
      ['update public.fundings set amount = p_amount,', 'update public.fundings set psf = coalesce(p_psf, psf), amount = p_amount,'],
      ['rep_id, rep_name, source, match_key, extra)', 'rep_id, rep_name, source, match_key, psf, extra)'],
      ['coalesce(rname, ''''), ''manual'', k,', 'coalesce(rname, ''''), ''manual'', k, p_psf,']
    ] loop
      g := replace(f, r[1], r[2]);
      if g = f then raise exception 'mark_funded was not as expected (%): nothing was changed.', r[1]; end if;
      f := g;
    end loop;
    drop function public.mark_funded(text, text, numeric, date, numeric, int, text, text, text, text);
    execute f;
    revoke all on function public.mark_funded(text, text, numeric, date, numeric, int, text, text, text, text, numeric) from public, anon;
    grant execute on function public.mark_funded(text, text, numeric, date, numeric, int, text, text, text, text, numeric) to authenticated;
  end if;

  select pg_get_functiondef(p.oid) into f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'edit_funding';
  if f !~ 'psf' then
    foreach r slice 1 in array array[
      ['  if p ? ''date'' then', E'  if p ? ''psf'' then f.psf := (p->>''psf'')::numeric; end if;\n  if f.psf is distinct from o.psf and (f.psf < 0 or f.psf > f.amount) then raise exception ''PSF must be between 0 and the funded amount.''; end if;\n  if p ? ''date'' then'],
      ['  if f.funded_at <> o.funded_at then ch :=', E'  if f.psf is distinct from o.psf then ch := ch || format(''PSF %s → %s'', coalesce(''$'' || o.psf, ''—''), coalesce(''$'' || f.psf, ''—'')); end if;\n  if f.funded_at <> o.funded_at then ch :='],
      ['set lender_id = f.lender_id, amount = f.amount,', 'set lender_id = f.lender_id, psf = f.psf, amount = f.amount,']
    ] loop
      g := replace(f, r[1], r[2]);
      if g = f then raise exception 'edit_funding was not as expected (%): nothing was changed.', r[1]; end if;
      f := g;
    end loop;
    execute f;
  end if;
end $$;

-- 3. December PSF already in the Funding Book, copied to the same funding here (only where the CRM has none).
--    NEO International ($400 in the Book, but the merchant declined to pay on 12/18) is left out until confirmed.
update public.fundings f set psf = v.psf
from public.deals d, (values
  ('D-1005', '2026-12-02', 30000, 900), ('D-1006', '2026-12-03', 20000, 800), ('D-1004', '2026-12-07', 25000, 750),
  ('D-1003', '2026-12-07',  8000, 400), ('D-1008', '2026-12-15',  5000, 400), ('D-1008', '2026-12-16',  8000, 400),
  ('D-1001', '2026-12-15',  6500, 325), ('D-1098', '2026-12-22', 15000, 750)) as v(code, day, amount, psf)
where d.id = f.deal_id and d.code = v.code and f.amount = v.amount and f.psf is null
  and (f.funded_at at time zone 'America/New_York')::date = v.day::date;

select 'DONE psf' as done, count(*) filter (where psf is not null) as with_psf, sum(psf) as total from public.fundings;
