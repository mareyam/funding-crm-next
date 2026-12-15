-- Anyone can join with Google and becomes an agent who sees only their own work.
-- Two tables were still readable by every member; limit them like deals.

-- Deal notes: only on deals you can see (owner sees all).
create or replace function private.can_see_deal_code(p_ws uuid, p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_owner(p_ws) or exists (
    select 1 from public.deals d
     where d.workspace_id = p_ws and d.code = p_code and d.owner_id = private.my_member_id(p_ws))
$$;
drop policy if exists deal_notes_read on public.deal_notes;
drop policy if exists deal_notes_ins on public.deal_notes;
create policy deal_notes_read on public.deal_notes for select to authenticated using (private.can_see_deal_code(workspace_id, deal_code));
create policy deal_notes_ins  on public.deal_notes for insert to authenticated
  with check (private.can_see_deal_code(workspace_id, deal_code) and author_id = private.my_member_id(workspace_id));

-- Contacts: owner sees all; agents see lenders and partners, and merchants only when the merchant
-- belongs to one of their own deals (matched by email or business name).
create or replace function private.can_see_contact(c public.contacts) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_owner(c.workspace_id)
      or (private.is_member(c.workspace_id) and c.kind <> 'merchant')
      or exists (select 1 from public.deals d
                  where d.workspace_id = c.workspace_id and d.owner_id = private.my_member_id(c.workspace_id)
                    and ((c.email <> '' and lower(d.contact_email) = lower(c.email))
                      or (c.company <> '' and lower(d.business) = lower(c.company))
                      or (c.name <> '' and lower(d.business) = lower(c.name))))
$$;
drop policy if exists contacts_read on public.contacts;
drop policy if exists contacts_upd on public.contacts;
create policy contacts_read on public.contacts for select to authenticated using (private.can_see_contact(contacts));
create policy contacts_upd  on public.contacts for update to authenticated using (private.can_see_contact(contacts)) with check (private.is_member(workspace_id));
