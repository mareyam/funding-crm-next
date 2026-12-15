-- When someone joins (Google sign-in or an accepted invite), every owner gets a bell notification
-- with their name and email, linking to Settings where they can be removed.
create or replace function private.notify_new_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is null or new.role = 'owner' then return new; end if;
  if tg_op = 'UPDATE' and old.user_id is not null then return new; end if;
  insert into public.notifications(workspace_id, user_id, title, body, link)
  select new.workspace_id, o.user_id,
         'New person joined: ' || coalesce(nullif(new.name, ''), new.email),
         coalesce(new.email, '') || ' joined as ' || new.role || '. They only see their own deals. Remove them in Settings → Team if you do not know them.',
         '/settings'
    from public.members o
   where o.workspace_id = new.workspace_id and o.role = 'owner' and o.active and o.user_id is not null;
  return new;
end $$;

drop trigger if exists on_member_joined on public.members;
create trigger on_member_joined after insert or update of user_id on public.members
  for each row execute function private.notify_new_member();
