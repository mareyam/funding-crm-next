-- Stage emails (user, 12/21): 5 new email sequences that follow a deal's pipeline stage.
-- Only widens the list of allowed sequence names. No rows are changed or deleted.
alter table public.nurture_merchants drop constraint if exists nurture_merchants_sequence_check;
alter table public.nurture_merchants add constraint nurture_merchants_sequence_check
  check (sequence in ('offer','statements','renewal','stage_docs','stage_ona','stage_review','stage_accepted','stage_funded'));
