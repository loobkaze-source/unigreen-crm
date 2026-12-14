-- 0063: An SLA on a case — the Shell contract's work-order priority and the
-- time the response is due by (ART008 Section V: P5 site emergency → 4 hrs …
-- P1 look & feel → 5–30 days).
--
-- Both are optional. The SLA comes from one customer's contract and cases are
-- opened for every customer, so a case without a priority simply has no SLA.
-- No default and no backfill: the cases already here were never promised a
-- time, and giving them one now would light every old case up as late.
--
-- The due time is stored, not derived. The contract's actual target depends on
-- the site's Tier and the asset's priority, which Shell sets and the CRM does
-- not hold, so the app proposes one from the priority and the person opening
-- the case can move it to what Shell asked for.

alter table public.cases
  add column if not exists sla_priority text,
  add column if not exists sla_due_at   timestamptz;

do $$ begin
  alter table public.cases
    add constraint cases_sla_priority_check
    check (sla_priority in ('P1', 'P2', 'P3', 'P4', 'P5'));
exception when duplicate_object then null; end $$;

-- The open cases nearest their deadline are what the boards sort by.
create index if not exists idx_cases_sla_due
  on public.cases(org_id, sla_due_at)
  where sla_due_at is not null;
