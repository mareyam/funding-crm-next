-- Deal notes with @mentions. A mentioned teammate gets a row in public.notifications.
create table if not exists public.deal_notes (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  deal_code    text not null,
  author_id    uuid references public.members(id) on delete set null,
  body         text not null check (length(trim(body)) between 1 and 5000),
  mentions     uuid[] not null default '{}',
  created_at   timestamptz not null default now()
);
create index if not exists deal_notes_deal_idx on public.deal_notes(workspace_id, deal_code, created_at desc);
alter table public.deal_notes enable row level security;
drop policy if exists deal_notes_read on public.deal_notes;
drop policy if exists deal_notes_ins on public.deal_notes;
drop policy if exists deal_notes_del on public.deal_notes;
create policy deal_notes_read on public.deal_notes for select to authenticated using (private.is_member(workspace_id));
create policy deal_notes_ins  on public.deal_notes for insert to authenticated with check (private.is_member(workspace_id));
create policy deal_notes_del  on public.deal_notes for delete to authenticated using (author_id in (select id from public.members where user_id = (select auth.uid())));
select 'deal_notes ready' as ok;
