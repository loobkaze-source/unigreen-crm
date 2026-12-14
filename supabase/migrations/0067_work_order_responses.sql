-- ============================================================================
--  0067 — Each technician's record of jobs accepted and declined
--
--  One row each time a technician answers a job given to them: รับงาน
--  (accepted) or ปฏิเสธ (declined, with the reason they gave). Kept per
--  technician, so a technician's page can show how they answer the jobs they
--  are given, and a job's page can show who turned it down and why.
--
--  Declining also takes the job off the technician (the app clears
--  work_orders.technician_id); this table is what remembers it.
--
--  job_label is the job's code and title as they were, so the record still
--  reads after the job itself is deleted (work_order_id then goes null).
--
--  Backfilled with an "accepted" row for every job already accepted.
--  Safe to re-run.
-- ============================================================================

create table if not exists public.work_order_responses (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  work_order_id  uuid references public.work_orders(id) on delete set null,
  technician_id  uuid not null references public.technicians(id) on delete cascade,
  response       text not null check (response in ('accepted', 'declined')),
  reason         text,
  job_label      text not null default '',
  created_at     timestamptz not null default now(),
  created_by     uuid default auth.uid()
);
create index if not exists idx_wo_responses_technician
  on public.work_order_responses(technician_id, created_at desc);
create index if not exists idx_wo_responses_work_order
  on public.work_order_responses(work_order_id, created_at desc);

alter table public.work_order_responses enable row level security;
drop policy if exists work_order_responses_member_all on public.work_order_responses;
create policy work_order_responses_member_all on public.work_order_responses for all to authenticated
  using (public.is_org_member(org_id))
  with check (public.is_org_member(org_id));
grant select, insert, update, delete on public.work_order_responses to authenticated;

-- Jobs accepted before this table existed.
insert into public.work_order_responses
  (org_id, work_order_id, technician_id, response, job_label, created_at, created_by)
select w.org_id, w.id, w.technician_id, 'accepted',
       coalesce(nullif(trim(w.report_no), ''), 'WO-' || lpad(w.number::text, 4, '0'), 'ใบสั่งงาน')
         || ' · ' || w.title,
       w.accepted_at, w.accepted_by
from public.work_orders w
where w.accepted_at is not null
  and w.technician_id is not null
  and not exists (
    select 1 from public.work_order_responses r
    where r.work_order_id = w.id and r.technician_id = w.technician_id and r.response = 'accepted'
  );
