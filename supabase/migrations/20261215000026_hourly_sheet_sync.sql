-- Every hour (at :05), ask the live app to pull the submission sheet. Vercel's free plan only allows a daily timer.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname = 'crm-hourly-sheet-sync';
select cron.schedule('crm-hourly-sheet-sync', '5 * * * *',
  $$select net.http_get(url := 'https://funding-crm-next.vercel.app/api/cron/hourly', timeout_milliseconds := 300000)$$);
select jobname, schedule, active from cron.job where jobname = 'crm-hourly-sheet-sync';
