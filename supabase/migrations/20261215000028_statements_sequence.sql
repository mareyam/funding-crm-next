-- Nurture Sequence 2: "Get bank statements". A second, separate email-only sequence for 8 groups
-- (Renewal, Win-back, Not Approved, Killed in Finals, Offer Not Accepted, Web/FB leads, Tycoon, Fundly).
-- One person (email address) is only ever in ONE sequence. Up to 8 emails over 4 weeks, max 2 a week, weekdays.
alter table public.nurture_merchants add column if not exists sequence text not null default 'offer';
alter table public.nurture_merchants add column if not exists segment text not null default '';
alter table public.nurture_merchants drop constraint if exists nurture_merchants_sequence_check;
alter table public.nurture_merchants add constraint nurture_merchants_sequence_check check (sequence in ('offer','statements'));
create index if not exists nurture_merchants_ws_seq_idx on public.nurture_merchants(workspace_id, sequence, status);

alter table public.nurture_emails drop constraint if exists nurture_emails_step_check;
alter table public.nurture_emails add constraint nurture_emails_step_check check (step between 1 and 8);

-- the link the emails send for a new application (empty = the email asks them to reply instead)
alter table public.nurture_settings add column if not exists application_url text;
alter table public.nurture_settings add column if not exists statements_imported_at timestamptz;
select 'DONE statements sequence' as done;
