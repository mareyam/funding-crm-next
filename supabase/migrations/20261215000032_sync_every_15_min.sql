-- Background sync (sheets, Gmail and Jotform catch-up, stip follow-up, nurture, daily backup) every 15 minutes on the new link.
select cron.schedule('crm-hourly-sheet-sync', '*/15 * * * *',
  $$select net.http_get(url := 'https://funding-crm-allstatefundpros.vercel.app/api/cron/hourly', timeout_milliseconds := 300000)$$);
