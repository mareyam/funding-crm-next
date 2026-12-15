-- Two new lost stages: "Not Approved" (after Lender Review) and "Killed in Finals" (after Offer Accepted).
do $$
declare st record; r record;
begin
  for st in select * from (values ('NAP','Not Approved','REV'), ('KIF','Killed in Finals','ACC')) v(k, n, after_key) loop
    for r in select workspace_id, position from public.pipeline_stages p where p.key = st.after_key
             and not exists (select 1 from public.pipeline_stages x where x.workspace_id = p.workspace_id and x.key = st.k) loop
      update public.pipeline_stages set position = position + 1 where workspace_id = r.workspace_id and position > r.position;
      insert into public.pipeline_stages (workspace_id, key, name, kind, probability, position)
      values (r.workspace_id, st.k, st.n, 'lost', 0, r.position + 1);
    end loop;
  end loop;
end $$;
select string_agg(key||'='||name, ', ' order by position) as stages from public.pipeline_stages;
