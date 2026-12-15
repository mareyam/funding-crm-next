-- New deal stage "Offer Not Accepted" right after "Offers Received" (a lost stage, shown on the board too).
update public.pipeline_stages set position = position + 1
  where key not in ('ONA') and position > (select p.position from public.pipeline_stages p where p.workspace_id = pipeline_stages.workspace_id and p.key = 'OFR')
  and not exists (select 1 from public.pipeline_stages x where x.workspace_id = pipeline_stages.workspace_id and x.key = 'ONA');
insert into public.pipeline_stages (workspace_id, key, name, kind, probability, position)
select o.workspace_id, 'ONA', 'Offer Not Accepted', 'lost', 0, o.position + 1
from public.pipeline_stages o where o.key = 'OFR'
on conflict (workspace_id, key) do nothing;
select key, name, kind, position from public.pipeline_stages order by workspace_id, position;
