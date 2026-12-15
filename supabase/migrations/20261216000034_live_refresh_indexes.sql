-- The "anything new?" check (LiveRefresh) asks each table for its newest row every minute.
-- Without these indexes every check read whole tables. Indexes only; no data changes.
create index if not exists deals_updated_at_idx on public.deals (updated_at desc);
create index if not exists activities_created_at_idx on public.activities (created_at desc);
create index if not exists offers_updated_at_idx on public.offers (updated_at desc);
create index if not exists submissions_updated_at_idx on public.submissions (updated_at desc);
create index if not exists documents_updated_at_idx on public.documents (updated_at desc);
create index if not exists jotform_submissions_updated_at_idx on public.jotform_submissions (updated_at desc);
create index if not exists tasks_updated_at_idx on public.tasks (updated_at desc);
