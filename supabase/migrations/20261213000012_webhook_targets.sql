-- Funding CRM: webhook delivery.
-- Webhook settings are owner-only, but events happen for agents too. This function lets any active
-- member's server request look up where to send one event in their own workspace, without being
-- able to read or change the webhook settings themselves.
create or replace function public.webhook_targets(ev text)
returns table (url text)
language sql stable security definer set search_path = '' as $$
  select w.url from public.webhooks w
  join public.members m on m.workspace_id = w.workspace_id
  where m.user_id = (select auth.uid()) and m.active and w.active and ev = any(w.events);
$$;
revoke all on function public.webhook_targets(text) from public, anon;
grant execute on function public.webhook_targets(text) to authenticated;
