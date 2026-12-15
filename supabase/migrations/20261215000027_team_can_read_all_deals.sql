-- Rule (12/15): anyone on the team can SEE every deal, but only the deal's owner (or an owner-role user) can CHANGE it.
-- Adds read-only policies next to the existing ones. Postgres allows a read if ANY read policy allows it,
-- and every insert/update/delete policy stays as it was (own deals only), so nothing new can be changed.

create or replace function private.can_read_deal(deal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.deals d where d.id = deal and private.is_member(d.workspace_id))
$$;
grant execute on function private.can_read_deal(uuid) to authenticated;

drop policy if exists deals_read_team on public.deals;
create policy deals_read_team on public.deals for select to authenticated using (private.is_member(workspace_id));

do $$ declare t text; begin
  foreach t in array array['submissions','offers','documents','fundings','intake_items'] loop
    execute format('drop policy if exists %I on public.%I', t||'_read_team', t);
    execute format('create policy %I on public.%I for select to authenticated using (deal_id is not null and private.can_read_deal(deal_id))', t||'_read_team', t);
  end loop;
  foreach t in array array['activities','tasks','calendar_events','calls','conversations'] loop
    execute format('drop policy if exists %I on public.%I', t||'_read_team', t);
    execute format('create policy %I on public.%I for select to authenticated using (deal_id is not null and private.can_read_deal(deal_id))', t||'_read_team', t);
  end loop;
  foreach t in array array['deal_notes','merchants','contacts'] loop
    execute format('drop policy if exists %I on public.%I', t||'_read_team', t);
    execute format('create policy %I on public.%I for select to authenticated using (private.is_member(workspace_id))', t||'_read_team', t);
  end loop;
end $$;

create or replace function private.can_read_doc_path(path text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare parts text[] := string_to_array(path, '/'); d uuid;
begin
  if array_length(parts, 1) < 3 then return false; end if;
  begin d := parts[2]::uuid; exception when others then return false; end;
  return exists (select 1 from public.deals x where x.id = d and x.workspace_id::text = parts[1] and private.is_member(x.workspace_id));
end $$;
grant execute on function private.can_read_doc_path(text) to authenticated;
drop policy if exists deal_docs_read_team on storage.objects;
create policy deal_docs_read_team on storage.objects for select to authenticated
  using (bucket_id = 'deal-documents' and private.can_read_doc_path(name));

select 'DONE team can read all deals' as done;
