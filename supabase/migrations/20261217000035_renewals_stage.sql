-- New board column "Renewals" right after "Funded" (funded clients ready to renew).
do $$
declare r record;
begin
  for r in select workspace_id, position from public.pipeline_stages p where p.name = 'Funded'
           and not exists (select 1 from public.pipeline_stages x where x.workspace_id = p.workspace_id and x.key = 'RNW') loop
    update public.pipeline_stages set position = position + 1 where workspace_id = r.workspace_id and position > r.position;
    insert into public.pipeline_stages (workspace_id, key, name, kind, probability, position)
    values (r.workspace_id, 'RNW', 'Renewals', 'won', 1, r.position + 1);
  end loop;
end $$;
select string_agg(key||'='||name, ', ' order by position) as stages from public.pipeline_stages;
