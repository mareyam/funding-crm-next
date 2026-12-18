-- Offer terms can have decimals (e.g. 4.5 months). Was a whole number, so 4.5 was saved as 5.
-- Safe: integer -> numeric keeps every existing value exactly. Nothing is deleted.
alter table public.offers alter column term type numeric using term::numeric;
select 'offers.term now accepts decimals' as done;
