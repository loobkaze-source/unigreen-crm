-- 0065: The EV charging station SLA levels, CAT1–CAT3 (UGP-POL-SLA-001 §4),
-- alongside Shell's P1–P5 on the same column.
--
-- Unlike Shell's, an EV level promises a resolution, not a response: the app
-- stops its clock when the charger is fixed (src/lib/sla.ts, slaStop), and
-- the due time it proposes depends on whether the station is in Bangkok and
-- its vicinity. The column still holds just the level and the due time.

alter table public.cases drop constraint if exists cases_sla_priority_check;
alter table public.cases
  add constraint cases_sla_priority_check
  check (sla_priority in ('P1', 'P2', 'P3', 'P4', 'P5', 'CAT1', 'CAT2', 'CAT3'));
