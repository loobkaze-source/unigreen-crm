-- ============================================================================
--  0059 — Technician teams (กองช่าง)
--
--  The technicians are worked in crews — ทีม A, ทีม B, ทีม C — and the
--  dispatcher thinks in crews before names. A technician is in one team at a
--  time (or none, while new); a team is just a name and an order to list it in.
--
--  Deleting a team leaves its technicians in place, teamless — the people are
--  the record, the team is how they are grouped this month. Safe to re-run.
-- ============================================================================

create table if not exists public.technician_teams (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  name        text not null,
  position    int  not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (org_id, name)
);
create index if not exists idx_technician_teams_org on public.technician_teams(org_id);

alter table public.technicians
  add column if not exists team_id uuid references public.technician_teams(id) on delete set null;
create index if not exists idx_technicians_team on public.technicians(team_id);

-- Same reach as the technicians themselves: anyone in the org who can edit a
-- technician can group them.
alter table public.technician_teams enable row level security;
drop policy if exists technician_teams_member_all on public.technician_teams;
create policy technician_teams_member_all on public.technician_teams for all to authenticated
  using (public.is_org_member(org_id))
  with check (public.is_org_member(org_id));
grant select, insert, update, delete on public.technician_teams to authenticated;

drop trigger if exists set_updated_at on public.technician_teams;
create trigger set_updated_at before update on public.technician_teams
  for each row execute function public.set_updated_at();

-- A team_id change on a technician is already written down by audit_technicians.
