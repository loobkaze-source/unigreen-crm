-- 0093: A case whose quotation has been sent to the EROM says so.
--
-- 'quote_approval' (ขออนุมัติใบเสนอราคา) sits between 'quoting' and 'billing'.
-- Marking an EROM email (erom_approvals, 0092) as sent moves its cases there
-- from 'quoting'; taking that back, or a refusal, returns them. An approval
-- leaves them: billing is still pressed by a person. Only cases at exactly the
-- expected status move, so one already billed is never pulled back.
--
-- In a trigger so the email and its cases change together or not at all. It
-- runs with the caller's rights, and the audit log names them.
--
-- Must go before the deploy: the app offers the new value. No email had been
-- made when this was written, so nothing needs moving. Safe to re-run.
alter type public.case_status add value if not exists 'quote_approval' before 'billing';

create or replace function public.erom_approval_moves_cases()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_from text;
  v_to   text;
begin
  if new.status = 'sent' then
    v_from := 'quoting';
    v_to := 'quote_approval';
  elsif new.status in ('draft', 'rejected') then
    v_from := 'quote_approval';
    v_to := 'quoting';
  else
    return null;
  end if;
  update public.cases c
     set status = v_to::public.case_status
   where c.org_id = new.org_id
     and c.status::text = v_from
     and c.id in (
       select q.case_id
         from public.erom_approval_items i
         join public.quotations q on q.id = i.quotation_id
        where i.approval_id = new.id
     );
  return null;
end;
$$;
revoke all on function public.erom_approval_moves_cases() from public, anon, authenticated;

drop trigger if exists erom_approval_moves_cases on public.erom_approvals;
create trigger erom_approval_moves_cases
  after update of status on public.erom_approvals
  for each row when (old.status is distinct from new.status)
  execute function public.erom_approval_moves_cases();
