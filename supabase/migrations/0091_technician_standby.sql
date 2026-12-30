-- ============================================================================
--  0091 — Stand by: at home, but ready to go to a site (ปฏิทินช่าง)
--
--  One row is one stretch of days one technician stands by. A table of its own
--  and not a kind of technician_days_off: everything that reads that table
--  takes a row in it to mean the person cannot be sent, and this means they can.
--
--  Everyone in the org reads it; admins and dispatchers write it, the same rule
--  as canSetStandby in lib/roles.ts.
--
--  New objects only, so it can go before the deploy. Without it the calendar
--  still opens, with no stand by on it. Safe to re-run.
-- ============================================================================

create table if not exists public.technician_standby (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  technician_id  uuid not null references public.technicians(id) on delete cascade,
  start_date     date not null,
  end_date       date not null,
  note           text not null default '',
  created_at     timestamptz not null default now(),
  created_by     uuid default auth.uid(),
  -- 31 days, as MAX_STANDBY_DAYS in lib/standby.ts.
  constraint technician_standby_span check (end_date >= start_date and end_date - start_date < 31),
  constraint technician_standby_once unique (technician_id, start_date, end_date)
);
create index if not exists idx_technician_standby_org_dates
  on public.technician_standby(org_id, start_date, end_date);

create or replace function public.can_set_standby(_org_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members m
     where m.org_id = _org_id
       and m.user_id = auth.uid()
       and (m.role in ('owner', 'admin') or m.app_roles && array['admin', 'Dispatcher'])
  );
$$;
revoke all on function public.can_set_standby(uuid) from public, anon;
grant execute on function public.can_set_standby(uuid) to authenticated;

alter table public.technician_standby enable row level security;

drop policy if exists technician_standby_member_read on public.technician_standby;
create policy technician_standby_member_read on public.technician_standby
  for select to authenticated
  using (public.is_org_member(org_id));

drop policy if exists technician_standby_insert on public.technician_standby;
create policy technician_standby_insert on public.technician_standby
  for insert to authenticated
  with check (
    public.can_set_standby(org_id)
    and exists (
      select 1 from public.technicians t
       where t.id = technician_id and t.org_id = technician_standby.org_id
    )
  );

drop policy if exists technician_standby_delete on public.technician_standby;
create policy technician_standby_delete on public.technician_standby
  for delete to authenticated
  using (public.can_set_standby(org_id));

-- A row is added or taken out, never changed.
revoke all on public.technician_standby from anon, authenticated;
grant select, insert, delete on public.technician_standby to authenticated;
