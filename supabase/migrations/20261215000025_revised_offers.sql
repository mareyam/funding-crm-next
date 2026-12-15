-- Offers can be "Revised": an older offer from a lender that a newer one replaced (kept as history).
alter table public.offers drop constraint if exists offers_status_check;
alter table public.offers add constraint offers_status_check check (status in ('Pending','Accepted','Declined','Revised'));
select 'offer statuses now: Pending, Accepted, Declined, Revised' as done;
