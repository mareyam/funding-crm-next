-- Each Nurture folder (Offer follow-up, Get bank statements, ...) has its own email workflow (user, 12/23).
-- Adds one field. Nothing is deleted or changed. Safe to run twice.
alter table public.email_workflows add column if not exists folder text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'email_workflows_folder_check') then
    alter table public.email_workflows add constraint email_workflows_folder_check check (folder in
      ('offer','statements','stage_docs','stage_ona','stage_review','stage_accepted','stage_funded','renewal','lender_outreach'));
  end if;
end $$;
-- one workflow per folder, also when two people press Save at the same moment
create unique index if not exists email_workflows_one_per_folder on public.email_workflows(workspace_id, folder) where status <> 'deleted';
notify pgrst, 'reload schema';
