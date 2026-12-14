-- ============================================================================
--  0062 — Days off for the technicians: holidays and leave (ปฏิทินช่าง)
--
--  One row is one stretch of days off, imported from Excel on the technician
--  calendar.
--
--    technician_id null      a holiday for everyone (company or public holiday)
--    technician_id set       that technician's leave (ลาป่วย, ลากิจ, พักร้อน …)
--
--  A row naming several technicians in the file becomes one row each here.
--  The same stretch with the same name for the same person (or for everyone)
--  is stored once: importing a file twice adds nothing the second time.
--
--  Deleting a technician deletes their leave with them. Safe to re-run.
-- ============================================================================

create table if not exists public.technician_days_off (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  technician_id  uuid references public.technicians(id) on delete cascade,
  start_date     date not null,
  end_date       date not null,
  title          text not null default '',
  created_at     timestamptz not null default now(),
  created_by     uuid default auth.uid(),
  constraint technician_days_off_order check (end_date >= start_date),
  constraint technician_days_off_once
    unique nulls not distinct (org_id, technician_id, start_date, end_date, title)
);
create index if not exists idx_technician_days_off_org_dates
  on public.technician_days_off(org_id, start_date, end_date);
create index if not exists idx_technician_days_off_tech
  on public.technician_days_off(technician_id);

-- Same reach as the technicians themselves.
alter table public.technician_days_off enable row level security;
drop policy if exists technician_days_off_member_all on public.technician_days_off;
create policy technician_days_off_member_all on public.technician_days_off for all to authenticated
  using (public.is_org_member(org_id))
  with check (public.is_org_member(org_id));
grant select, insert, update, delete on public.technician_days_off to authenticated;
