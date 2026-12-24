-- ============================================================================
--  0083 — กิจกรรม: a meeting, a course or an exam runs from one time to another
--
--  due_date stays the start (and the deadline of every other type); end_date is
--  when it finishes, the same day or a later one. Null = no end given. Run it
--  before the code that reads it is deployed. Safe to re-run.
-- ============================================================================

alter table public.activities add column if not exists end_date timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'activities_end_after_start') then
    alter table public.activities
      add constraint activities_end_after_start
      check (end_date is null or (due_date is not null and end_date > due_date));
  end if;
end $$;
