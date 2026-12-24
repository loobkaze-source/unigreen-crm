-- ============================================================================
--  0079 — Site-Duty: a Project Manager takes technicians for a project site,
--  and their job queue is locked while they are there
--
--  site_duties             one stretch on one project site: project code, site,
--                          Google Maps link, first and last day
--  site_duty_technicians   who was taken for it
--
--  The lock goes both ways, by Bangkok calendar day:
--
--    - a technician on site-duty cannot be given a job on those days, as its
--      lead or (before work starts) on its crew: the triggers below refuse it,
--      whichever screen or script asks;
--    - a technician who already has an open job on those days cannot be taken
--      for site-duty until the job is moved: save_site_duty refuses it, naming
--      the jobs.
--
--  A job with no appointment has no day to clash with and is not refused; it is
--  checked when it is given one. Nothing here looks at jobs already closed.
--
--  Everyone in the org may read. Only a Project Manager or an admin may write,
--  and only through save_site_duty (or by deleting a duty, which unlocks).
--
--  Deleting the site keeps the duty and its lock; the link and the project
--  code are the duty's own. Safe to re-run.
-- ============================================================================

create table if not exists public.site_duties (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id) on delete cascade,
  project_code  text not null,
  site_id       uuid references public.sites(id) on delete set null,
  map_url       text not null,
  start_date    date not null,
  end_date      date not null,
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid default auth.uid() references public.profiles(id) on delete set null,
  constraint site_duties_code   check (btrim(project_code) <> ''),
  constraint site_duties_map    check (map_url ~* '^https?://'),
  -- A year at most: longer is a mistyped date, and it would lock someone out.
  constraint site_duties_dates  check (end_date >= start_date and end_date - start_date < 366)
);
create index if not exists idx_site_duties_org_dates on public.site_duties(org_id, start_date, end_date);
create index if not exists idx_site_duties_site on public.site_duties(site_id);
create index if not exists idx_site_duties_created_by on public.site_duties(created_by);

create table if not exists public.site_duty_technicians (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  site_duty_id   uuid not null references public.site_duties(id) on delete cascade,
  technician_id  uuid not null references public.technicians(id) on delete cascade,
  created_at     timestamptz not null default now(),
  unique (site_duty_id, technician_id)
);
create index if not exists idx_site_duty_techs_technician on public.site_duty_technicians(technician_id);
create index if not exists idx_site_duty_techs_org on public.site_duty_technicians(org_id);

-- Who may assign it ----------------------------------------------------------
create or replace function public.can_assign_site_duty(_org_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_members m
     where m.org_id = _org_id
       and m.user_id = auth.uid()
       and (m.role in ('owner', 'admin') or m.app_roles && array['admin', 'Project Manager'])
  );
$$;
revoke all on function public.can_assign_site_duty(uuid) from public, anon;
grant execute on function public.can_assign_site_duty(uuid) to authenticated;

alter table public.site_duties enable row level security;
alter table public.site_duty_technicians enable row level security;
drop policy if exists site_duties_member_read on public.site_duties;
create policy site_duties_member_read on public.site_duties for select to authenticated
  using (public.is_org_member(org_id));
drop policy if exists site_duties_pm_delete on public.site_duties;
create policy site_duties_pm_delete on public.site_duties for delete to authenticated
  using (public.can_assign_site_duty(org_id));
drop policy if exists site_duty_technicians_member_read on public.site_duty_technicians;
create policy site_duty_technicians_member_read on public.site_duty_technicians for select to authenticated
  using (public.is_org_member(org_id));

revoke all on public.site_duties, public.site_duty_technicians from anon, authenticated;
grant select, delete on public.site_duties to authenticated;
grant select on public.site_duty_technicians to authenticated;

drop trigger if exists set_updated_at on public.site_duties;
create trigger set_updated_at before update on public.site_duties
  for each row execute function public.set_updated_at();
drop trigger if exists audit_site_duties on public.site_duties;
create trigger audit_site_duties after insert or update or delete on public.site_duties
  for each row execute function public.audit_row();
drop trigger if exists audit_site_duty_technicians on public.site_duty_technicians;
create trigger audit_site_duty_technicians
  after insert or update or delete on public.site_duty_technicians
  for each row execute function public.audit_row();

-- One technician's queue, one change at a time: a job and a site-duty saved in
-- the same moment would otherwise each miss the other. Held to the end of the
-- transaction.
create or replace function public.lock_technician_queue(_technician_id uuid)
returns void language sql volatile set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('technician-queue:' || _technician_id::text, 0));
$$;
revoke all on function public.lock_technician_queue(uuid) from public, anon, authenticated;

-- Taking technicians, and changing it ----------------------------------------
create or replace function public.save_site_duty(
  p_org_id        uuid,
  p_id            uuid,
  p_project_code  text,
  p_site_id       uuid,
  p_map_url       text,
  p_start         date,
  p_end           date,
  p_notes         text,
  p_technicians   uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id     uuid := p_id;
  v_techs  uuid[];
  v_had    uuid[] := '{}';
  v_old    public.site_duties;
  v_tech   uuid;
  v_clash  text;
begin
  if not public.can_assign_site_duty(p_org_id) then
    raise exception 'เฉพาะ Project Manager หรือแอดมินที่มอบหมาย Site-Duty ได้';
  end if;
  if coalesce(btrim(p_project_code), '') = '' then raise exception 'กรุณากรอกรหัสโครงการ'; end if;
  if coalesce(p_map_url, '') !~* '^https?://' then raise exception 'กรุณาใส่ลิงก์ Google Maps'; end if;
  if p_start is null or p_end is null then raise exception 'กรุณาเลือกวันที่เริ่มและวันที่สิ้นสุด'; end if;
  if p_end < p_start then raise exception 'วันที่สิ้นสุดอยู่ก่อนวันที่เริ่ม'; end if;
  if p_end - p_start >= 366 then raise exception 'ระยะเวลายาวเกิน 1 ปี — ตรวจวันที่อีกครั้ง'; end if;

  select coalesce(array_agg(distinct t order by t), '{}') into v_techs
    from unnest(p_technicians) t where t is not null;
  if cardinality(v_techs) = 0 then raise exception 'กรุณาเลือกช่างอย่างน้อย 1 คน'; end if;

  if p_id is not null then
    select * into v_old from public.site_duties where id = p_id and org_id = p_org_id for update;
    if not found then raise exception 'ไม่พบรายการนี้ — อาจถูกลบไปแล้ว'; end if;
    select coalesce(array_agg(technician_id), '{}') into v_had
      from public.site_duty_technicians where site_duty_id = p_id;
  end if;

  -- The site may have been deleted since; a duty that has lost it can still be
  -- changed, but a site that is named has to be this org's.
  if p_site_id is null and (p_id is null or v_old.site_id is not null) then
    raise exception 'กรุณาเลือกไซต์งาน';
  end if;
  if p_site_id is not null
     and not exists (select 1 from public.sites s where s.id = p_site_id and s.org_id = p_org_id) then
    raise exception 'ไม่พบไซต์งานนี้ — อาจถูกลบไปแล้ว';
  end if;
  -- Someone since put on พักงาน may stay on a duty they are already on.
  if exists (
    select 1 from unnest(v_techs) x
     where not exists (
       select 1 from public.technicians t
        where t.id = x and t.org_id = p_org_id and (t.active or t.id = any(v_had)))
  ) then
    raise exception 'มีช่างบางคนที่ไม่อยู่ในกองช่างหรือพักงานอยู่ — โหลดหน้าใหม่แล้วเลือกอีกครั้ง';
  end if;

  -- In one order for everyone, so two saves cannot wait on each other.
  foreach v_tech in array v_techs loop
    perform public.lock_technician_queue(v_tech);
  end loop;

  select string_agg(line, E'\n' order by line) into v_clash from (
    select format('%s ติด Site-Duty โครงการ %s (%s – %s)',
                  coalesce(nullif(btrim(t.nickname), ''), t.name), d.project_code,
                  to_char(d.start_date, 'DD-MM-YYYY'), to_char(d.end_date, 'DD-MM-YYYY')) as line
      from public.site_duty_technicians dt
      join public.site_duties d on d.id = dt.site_duty_id
      join public.technicians t on t.id = dt.technician_id
     where dt.technician_id = any(v_techs)
       and d.id is distinct from p_id
       and d.start_date <= p_end and d.end_date >= p_start
    union all
    select format('%s ติดใบงาน %s %s (%s)',
                  coalesce(nullif(btrim(t.nickname), ''), t.name),
                  coalesce(nullif(btrim(j.report_no), ''),
                           'WO-' || lpad(j.number::text, greatest(4, length(j.number::text)), '0')),
                  j.title, to_char(j.first_day, 'DD-MM-YYYY'))
      from (
        select w.id, w.number, w.report_no, w.title, w.technician_id,
               (w.scheduled_start at time zone 'Asia/Bangkok')::date as first_day,
               (greatest(w.scheduled_start, w.scheduled_end) at time zone 'Asia/Bangkok')::date as last_day
          from public.work_orders w
         where w.org_id = p_org_id
           and w.scheduled_start is not null
           and w.status::text not in ('review', 'completed', 'cancelled', 'declined')
      ) j
      join public.technicians t
        on t.id = j.technician_id
        or t.id in (select c.technician_id from public.work_order_technicians c where c.work_order_id = j.id)
     where t.id = any(v_techs)
       and j.first_day <= p_end and j.last_day >= p_start
       -- What the duty already lived with does not stop it being shortened or
       -- having its note changed.
       and not (t.id = any(v_had) and j.first_day <= v_old.end_date and j.last_day >= v_old.start_date)
  ) clashes;
  if v_clash is not null then
    raise exception E'ล็อกคิวไม่ได้ ช่างมีงานในช่วงวันนี้อยู่แล้ว:\n%', v_clash;
  end if;

  if p_id is null then
    insert into public.site_duties (org_id, project_code, site_id, map_url, start_date, end_date, notes, created_by)
    values (p_org_id, btrim(p_project_code), p_site_id, btrim(p_map_url), p_start, p_end,
            nullif(btrim(p_notes), ''), auth.uid())
    returning id into v_id;
  else
    update public.site_duties
       set project_code = btrim(p_project_code), site_id = p_site_id, map_url = btrim(p_map_url),
           start_date = p_start, end_date = p_end, notes = nullif(btrim(p_notes), '')
     where id = p_id;
    delete from public.site_duty_technicians
     where site_duty_id = p_id and technician_id <> all(v_techs);
  end if;
  insert into public.site_duty_technicians (org_id, site_duty_id, technician_id)
  select p_org_id, v_id, x from unnest(v_techs) x
  on conflict (site_duty_id, technician_id) do nothing;
  return v_id;
end;
$$;
revoke all on function public.save_site_duty(uuid, uuid, text, uuid, text, date, date, text, uuid[]) from public, anon;
grant execute on function public.save_site_duty(uuid, uuid, text, uuid, text, date, date, text, uuid[]) to authenticated;

-- The lock, on the jobs' side ------------------------------------------------
/* Raises when the technician is on site-duty on any day of the appointment. */
create or replace function public.assert_not_on_site_duty(
  _technician_id uuid, _start timestamptz, _end timestamptz
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v record;
begin
  perform public.lock_technician_queue(_technician_id);
  select coalesce(nullif(btrim(t.nickname), ''), t.name) as who, d.project_code, d.start_date, d.end_date
    into v
    from public.site_duty_technicians dt
    join public.site_duties d on d.id = dt.site_duty_id
    join public.technicians t on t.id = dt.technician_id
   where dt.technician_id = _technician_id
     and d.start_date <= (greatest(_start, _end) at time zone 'Asia/Bangkok')::date
     and d.end_date   >= (_start at time zone 'Asia/Bangkok')::date
   order by d.start_date
   limit 1;
  if found then
    raise exception 'ช่าง % ถูกล็อกคิว Site-Duty โครงการ % (% – %) — เลือกช่างคนอื่นหรือเปลี่ยนวันนัด',
      v.who, v.project_code, to_char(v.start_date, 'DD-MM-YYYY'), to_char(v.end_date, 'DD-MM-YYYY');
  end if;
end;
$$;
revoke all on function public.assert_not_on_site_duty(uuid, timestamptz, timestamptz) from public, anon, authenticated;

create or replace function public.guard_job_site_duty()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.technician_id is null or new.scheduled_start is null
     or new.status::text in ('review', 'completed', 'cancelled') then
    return null;
  end if;
  -- Only a job that is being given, moved or reopened. Anything else about it
  -- can always be saved.
  if tg_op = 'UPDATE'
     and new.technician_id is not distinct from old.technician_id
     and new.scheduled_start is not distinct from old.scheduled_start
     and new.scheduled_end is not distinct from old.scheduled_end
     and old.status::text not in ('review', 'completed', 'cancelled') then
    return null;
  end if;
  perform public.assert_not_on_site_duty(new.technician_id, new.scheduled_start, new.scheduled_end);
  return null;
end;
$$;
drop trigger if exists guard_site_duty on public.work_orders;
create trigger guard_site_duty
  after insert or update of technician_id, scheduled_start, scheduled_end, status on public.work_orders
  for each row execute function public.guard_job_site_duty();

-- The crew is who is being sent only until work starts; after that the list is
-- the record of who came, and a record is not refused.
create or replace function public.guard_crew_site_duty()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  j record;
begin
  select scheduled_start, scheduled_end, status::text as status into j
    from public.work_orders where id = new.work_order_id;
  if j.scheduled_start is not null and j.status in ('new', 'scheduled') then
    perform public.assert_not_on_site_duty(new.technician_id, j.scheduled_start, j.scheduled_end);
  end if;
  return null;
end;
$$;
drop trigger if exists guard_site_duty on public.work_order_technicians;
create trigger guard_site_duty after insert on public.work_order_technicians
  for each row execute function public.guard_crew_site_duty();
revoke all on function public.guard_job_site_duty(), public.guard_crew_site_duty() from public, anon, authenticated;
