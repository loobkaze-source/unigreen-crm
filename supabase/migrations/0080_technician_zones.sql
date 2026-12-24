-- ============================================================================
--  0080 — Zones: which part of the country a technician covers (ช่างเขต)
--
--  zones holds the region codes a technician looks after, several at once for
--  a subcontractor who covers more than one:
--
--    BKK กรุงเทพฯ และปริมณฑล · CEN กลาง/ตะวันออก/ตะวันตก · NOR เหนือ
--    ISN ตะวันออกเฉียงเหนือ · SOU ใต้
--
--  Empty = not a ช่างเขต. Which province is in which zone lives in the app
--  (src/lib/thai-region.ts, REGIONS); the codes here must match it.
--  Nothing is refused by zone: any technician can still be given any job.
--  Safe to re-run.
-- ============================================================================

alter table public.technicians
  add column if not exists zones text[] not null default '{}';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'technicians_zones_known'
  ) then
    alter table public.technicians
      add constraint technicians_zones_known
      check (zones <@ array['BKK','CEN','NOR','ISN','SOU']::text[]);
  end if;
end $$;
