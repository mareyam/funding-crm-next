-- The app accepts blank (0) factor/term and free-text states; match it so real records always save.
alter table public.offers drop constraint if exists offers_factor_check;
alter table public.offers add  constraint offers_factor_check check (factor >= 0);
alter table public.offers drop constraint if exists offers_term_check;
alter table public.offers add  constraint offers_term_check check (term >= 0);
alter table public.deals     drop constraint if exists deals_state_check;
alter table public.leads     drop constraint if exists leads_state_check;
alter table public.merchants drop constraint if exists merchants_state_check;
alter table public.tasks drop constraint if exists tasks_title_check;
alter table public.tasks add  constraint tasks_title_check check (length(trim(title)) between 1 and 1000);
