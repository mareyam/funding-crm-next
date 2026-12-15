-- Everyone on the team can see Jotform submissions (read only); processing and retries stay owner-only.
drop policy if exists jotform_read_team on public.jotform_submissions;
create policy jotform_read_team on public.jotform_submissions for select to authenticated using (private.is_member(workspace_id));
select 'DONE jotform team read' as done;
