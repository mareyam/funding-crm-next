-- amerikick1 had no timer: run the background job (December sheet, Gmail + Jotform catch-up, automations incl. renewals,
-- daily backup, approved Nurture emails only) every 15 minutes on the live link.
select cron.schedule('crm-15-min-sync', '*/15 * * * *',
  $$select net.http_get(url := 'https://funding-crm-next.vercel.app/api/cron/hourly', timeout_milliseconds := 300000)$$);
