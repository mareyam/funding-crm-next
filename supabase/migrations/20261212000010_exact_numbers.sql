-- Store numbers exactly as the app has them (e.g. factor 1.49999, points 5.125): no fixed decimals.
alter table public.fundings drop column commission;
alter table public.ads      alter column spend type numeric;
alter table public.deals    alter column amount type numeric, alter column avg_daily_balance type numeric, alter column monthly_revenue type numeric;
alter table public.fundings alter column amount type numeric, alter column points type numeric;
alter table public.leads    alter column amount type numeric;
alter table public.lenders  alter column max_amount type numeric, alter column min_adb type numeric, alter column min_amount type numeric,
                            alter column min_revenue type numeric, alter column points type numeric;
alter table public.offers   alter column amount type numeric, alter column factor type numeric, alter column points type numeric;
alter table public.pipeline_stages alter column probability type numeric;
alter table public.workspaces alter column default_points type numeric, alter column partner_split type numeric;
-- same formula as the original app: commission = round(amount × points ÷ 100)
alter table public.fundings add column commission numeric generated always as (round(amount * points / 100)) stored;
