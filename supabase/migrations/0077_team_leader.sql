-- ============================================================================
--  0077 — Teams: a leader, technicians in several of them, and jobs given to one
--
--  technician_team_members: who is in which team. A technician can be in
--  several (Solar A and EV), which technicians.team_id (0059) could not say.
--  Everyone in a team today is copied over. The old column stays only so the
--  version of the app running while this is applied keeps working; nothing
--  reads it any more.
--
--  technician_teams.leader_id: the หัวหน้าทีม. Everyone else in the team is a
--  ลูกทีม. A job given to the team is the leader's to accept and close; the
--  members go on its crew (work_order_technicians).
--
--  work_orders.team_id: the team the job was given to, so the form can show it
--  again, and so taking the job off the team takes its members off too.
--
--  A leader taken out of the team stops leading it, whichever screen did it.
--  Safe to re-run.
-- ============================================================================

create table if not exists public.technician_team_members (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  team_id        uuid not null references public.technician_teams(id) on delete cascade,
  technician_id  uuid not null references public.technicians(id) on delete cascade,
  created_at     timestamptz not null default now(),
  unique (team_id, technician_id)
);
create index if not exists idx_team_members_technician on public.technician_team_members(technician_id);
create index if not exists idx_team_members_org on public.technician_team_members(org_id);

alter table public.technician_team_members enable row level security;
drop policy if exists technician_team_members_member_all on public.technician_team_members;
create policy technician_team_members_member_all on public.technician_team_members
  for all to authenticated
  using (public.is_org_member(org_id))
  with check (public.is_org_member(org_id));
grant select, insert, update, delete on public.technician_team_members to authenticated;

insert into public.technician_team_members (org_id, team_id, technician_id)
select t.org_id, t.team_id, t.id
  from public.technicians t
 where t.team_id is not null
on conflict (team_id, technician_id) do nothing;

comment on column public.technicians.team_id is
  'Unused since 0077: see technician_team_members.';

-- Joining and leaving a team was written down while it was a column on the
-- technician; it still is.
drop trigger if exists audit_technician_team_members on public.technician_team_members;
create trigger audit_technician_team_members
  after insert or update or delete on public.technician_team_members
  for each row execute function public.audit_row();

alter table public.technician_teams
  add column if not exists leader_id uuid references public.technicians(id) on delete set null;
create index if not exists idx_technician_teams_leader on public.technician_teams(leader_id);

alter table public.work_orders
  add column if not exists team_id uuid references public.technician_teams(id) on delete set null;
create index if not exists idx_work_orders_team on public.work_orders(team_id);

create or replace function public.clear_team_leader()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.technician_teams
     set leader_id = null
   where id = old.team_id
     and leader_id = old.technician_id;
  return null;
end;
$$;

drop trigger if exists clear_team_leader on public.technician_team_members;
create trigger clear_team_leader after delete on public.technician_team_members
  for each row execute function public.clear_team_leader();
