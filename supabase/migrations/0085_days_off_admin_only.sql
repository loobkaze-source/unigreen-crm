-- ============================================================================
--  0085 — Holidays and leave are an admin's to change
--
--  0062 let every member of the org write technician_days_off. The วันหยุด/วันลา
--  button and its server actions are now for admins only; this holds the same
--  rule in the database, for whoever does not come through them.
--
--  Everyone in the org still reads the table: the calendars, Site-Duty, the
--  work report and the wall screen all draw from it.
--
--  "Admin" is what the app calls one (isAdmin in lib/data.ts): an owner or
--  admin of the org, or anyone holding the admin role in app_roles.
--
--  Touches no rows. Safe to re-run.
-- ============================================================================

create or replace function public.can_edit_days_off(_org_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members m
     where m.org_id = _org_id
       and m.user_id = auth.uid()
       and (m.role in ('owner', 'admin') or 'admin' = any (m.app_roles))
  );
$$;
revoke all on function public.can_edit_days_off(uuid) from public, anon;
grant execute on function public.can_edit_days_off(uuid) to authenticated;

begin;

alter table public.technician_days_off enable row level security;

-- Policies add up: while the old one stands, the new ones restrict nothing.
drop policy if exists technician_days_off_member_all on public.technician_days_off;

drop policy if exists technician_days_off_member_read on public.technician_days_off;
create policy technician_days_off_member_read on public.technician_days_off
  for select to authenticated
  using (public.is_org_member(org_id));

drop policy if exists technician_days_off_admin_insert on public.technician_days_off;
create policy technician_days_off_admin_insert on public.technician_days_off
  for insert to authenticated
  with check (public.can_edit_days_off(org_id));

drop policy if exists technician_days_off_admin_update on public.technician_days_off;
create policy technician_days_off_admin_update on public.technician_days_off
  for update to authenticated
  using (public.can_edit_days_off(org_id))
  with check (public.can_edit_days_off(org_id));

drop policy if exists technician_days_off_admin_delete on public.technician_days_off;
create policy technician_days_off_admin_delete on public.technician_days_off
  for delete to authenticated
  using (public.can_edit_days_off(org_id));

commit;
