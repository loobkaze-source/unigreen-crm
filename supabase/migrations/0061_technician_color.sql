-- ============================================================================
--  0061 — A colour for each technician (กองช่าง)
--
--  Each technician gets their own colour so they can be told apart at a glance.
--  It is picked on the กองช่าง page from a fixed palette of 100 strong colours
--  (src/lib/technician-colors.ts). Anyone without one is given one at random
--  the next time the page opens. The column holds "#rrggbb", or null until
--  then. Safe to re-run.
-- ============================================================================

alter table public.technicians add column if not exists color text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'technicians_color_hex'
  ) then
    alter table public.technicians
      add constraint technicians_color_hex check (color is null or color ~ '^#[0-9a-f]{6}$');
  end if;
end $$;
