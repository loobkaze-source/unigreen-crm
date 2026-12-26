-- ============================================================================
--  0084 — Site-Duty: technicians come and go during a project
--
--  A row of site_duty_technicians is now one stay (เข้า–ออก) of one technician,
--  with its own first and last day inside the duty's. Someone who leaves and
--  comes back has several rows. Their queue is locked on the days of their
--  stays only, not for the whole project.
--
--  save_site_duty_stays takes the stays and holds every rule 0079 did.
--  save_site_duty stays for the app version still running while this is
--  deployed: it puts everyone on for the whole duty. Rows already there get
--  the duty's own days, so nothing changes until a stay is edited.
--  Safe to re-run.
-- ============================================================================

alter table public.site_duty_technicians
  add column if not exists start_date date,
  add column if not exists end_date   date;
update public.site_duty_technicians dt
   set start_date = d.start_date, end_date = d.end_date
  from public.site_duties d
 where d.id = dt.site_duty_id and (dt.start_date is null or dt.end_date is null);
alter table public.site_duty_technicians
  alter column start_date set not null,
  alter column end_date   set not null;

alter table public.site_duty_technicians
  drop constraint if exists site_duty_technicians_site_duty_id_technician_id_key;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'site_duty_technicians_stay') then
    alter table public.site_duty_technicians
      add constraint site_duty_technicians_stay unique (site_duty_id, technician_id, start_date),
      add constraint site_duty_technicians_dates check (end_date >= start_date);
  end if;
end $$;

create or replace function public.save_site_duty_stays(
  p_org_id        uuid,
  p_id            uuid,
  p_project_code  text,
  p_site_id       uuid,
  p_map_url       text,
  p_start         date,
  p_end           date,
  p_notes         text,
  p_stays         jsonb  -- [{technician_id, start_date, end_date}]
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

  select coalesce(array_agg(distinct s.technician_id order by s.technician_id), '{}') into v_techs
    from jsonb_to_recordset(p_stays) s(technician_id uuid);
  if cardinality(v_techs) = 0 then raise exception 'กรุณาเลือกช่างอย่างน้อย 1 คน'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_stays) s(technician_id uuid, start_date date, end_date date)
     where s.technician_id is null or s.start_date is null or s.end_date is null
        or s.end_date < s.start_date or s.start_date < p_start or s.end_date > p_end
  ) then
    raise exception 'วันเข้า–ออกของช่างต้องครบ และอยู่ในช่วงวันของโครงการ';
  end if;
  if exists (
    select 1 from (
      select s.start_date,
             lag(s.end_date) over (partition by s.technician_id order by s.start_date, s.end_date) as before
        from jsonb_to_recordset(p_stays) s(technician_id uuid, start_date date, end_date date)
    ) x where x.start_date <= x.before
  ) then
    raise exception 'ช่างคนเดียวกันมีช่วงเข้า–ออกซ้อนกัน';
  end if;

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
                  to_char(dt.start_date, 'DD-MM-YYYY'), to_char(dt.end_date, 'DD-MM-YYYY')) as line
      from public.site_duty_technicians dt
      join public.site_duties d on d.id = dt.site_duty_id
      join public.technicians t on t.id = dt.technician_id
     where d.id is distinct from p_id
       and exists (
         select 1 from jsonb_to_recordset(p_stays) s(technician_id uuid, start_date date, end_date date)
          where s.technician_id = dt.technician_id
            and dt.start_date <= s.end_date and dt.end_date >= s.start_date)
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
     where exists (
         select 1 from jsonb_to_recordset(p_stays) s(technician_id uuid, start_date date, end_date date)
          where s.technician_id = t.id
            and j.first_day <= s.end_date and j.last_day >= s.start_date)
       -- What a stay already lived with does not stop it being shortened or
       -- the duty having its note changed.
       and not exists (
         select 1 from public.site_duty_technicians h
          where h.site_duty_id = p_id and h.technician_id = t.id
            and j.first_day <= h.end_date and j.last_day >= h.start_date)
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
    delete from public.site_duty_technicians dt
     where dt.site_duty_id = p_id
       and not exists (
         select 1 from jsonb_to_recordset(p_stays) s(technician_id uuid, start_date date, end_date date)
          where s.technician_id = dt.technician_id and s.start_date = dt.start_date);
  end if;
  insert into public.site_duty_technicians as dt (org_id, site_duty_id, technician_id, start_date, end_date)
  select p_org_id, v_id, s.technician_id, s.start_date, s.end_date
    from jsonb_to_recordset(p_stays) s(technician_id uuid, start_date date, end_date date)
  on conflict (site_duty_id, technician_id, start_date)
    do update set end_date = excluded.end_date where dt.end_date <> excluded.end_date;
  return v_id;
end;
$$;
revoke all on function public.save_site_duty_stays(uuid, uuid, text, uuid, text, date, date, text, jsonb) from public, anon;
grant execute on function public.save_site_duty_stays(uuid, uuid, text, uuid, text, date, date, text, jsonb) to authenticated;

-- For the version of the app that knows no stays: everyone, the whole duty.
create or replace function public.save_site_duty(
  p_org_id uuid, p_id uuid, p_project_code text, p_site_id uuid, p_map_url text,
  p_start date, p_end date, p_notes text, p_technicians uuid[]
)
returns uuid language sql volatile security definer set search_path = '' as $$
  select public.save_site_duty_stays(
    p_org_id, p_id, p_project_code, p_site_id, p_map_url, p_start, p_end, p_notes,
    (select coalesce(jsonb_agg(jsonb_build_object(
              'technician_id', t, 'start_date', p_start, 'end_date', p_end)), '[]'::jsonb)
       from (select distinct x as t from unnest(p_technicians) x where x is not null) q));
$$;

-- The lock on the jobs' side: the days of the stay, not of the project --------
/* Raises when the technician is staying on a site on any day of the appointment. */
create or replace function public.assert_not_on_site_duty(
  _technician_id uuid, _start timestamptz, _end timestamptz
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v record;
begin
  perform public.lock_technician_queue(_technician_id);
  select coalesce(nullif(btrim(t.nickname), ''), t.name) as who, d.project_code, dt.start_date, dt.end_date
    into v
    from public.site_duty_technicians dt
    join public.site_duties d on d.id = dt.site_duty_id
    join public.technicians t on t.id = dt.technician_id
   where dt.technician_id = _technician_id
     and dt.start_date <= (greatest(_start, _end) at time zone 'Asia/Bangkok')::date
     and dt.end_date   >= (_start at time zone 'Asia/Bangkok')::date
   order by dt.start_date
   limit 1;
  if found then
    raise exception 'ช่าง % ถูกล็อกคิว Site-Duty โครงการ % (% – %) — เลือกช่างคนอื่นหรือเปลี่ยนวันนัด',
      v.who, v.project_code, to_char(v.start_date, 'DD-MM-YYYY'), to_char(v.end_date, 'DD-MM-YYYY');
  end if;
end;
$$;
