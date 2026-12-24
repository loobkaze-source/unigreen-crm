-- ============================================================================
--  0081 — A sixth zone: EAS ภาคตะวันออก, split out of CEN
--
--  Second draft of "รหัสจ่ายงานช่างตามภาค" (24-12-2026). The seven eastern
--  provinces leave CEN (src/lib/thai-region.ts, REGIONS). No technician is
--  based in the east yet, so the CEN team covers EAS as well: whoever has CEN
--  when the zone is first added is given EAS too. Safe to re-run: later runs
--  leave technicians alone, so an EAS taken off by hand stays off.
-- ============================================================================

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'technicians_zones_known'
      and pg_get_constraintdef(oid) like '%EAS%'
  ) then
    return;
  end if;

  alter table public.technicians drop constraint if exists technicians_zones_known;
  alter table public.technicians
    add constraint technicians_zones_known
    check (zones <@ array['BKK','CEN','EAS','NOR','ISN','SOU']::text[]);

  update public.technicians
     set zones = array_append(zones, 'EAS')
   where 'CEN' = any(zones) and not 'EAS' = any(zones);
end $$;
