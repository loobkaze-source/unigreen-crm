-- 0060: The MRD department is now called SER.
--
-- Everything that says which department owns the work moves across: the
-- department on each case, the Service Board each work order and contract runs
-- on, and who is a member of that board. New cases and contracts are numbered
-- SER-….
--
-- Numbers already handed out stay as they are. MRD-1126-00001 is printed on
-- reports customers already hold, and a number that changes under them stops
-- being a reference. A further visit on one of those cases still reads
-- MRD-1126-00001-02, because a report number follows its case's code.
--
-- The counters move too, so the serial carries on rather than restarting: the
-- month that issued MRD-1226-00019 continues at SER-1226-00020, and "00019"
-- never names two different cases in the same month.

-- New rows with no department given land on SER.
create or replace function public.assign_case_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dept   text;
  v_period text;
  v_no     integer;
begin
  if new.code is not null and btrim(new.code) <> '' then
    return new;
  end if;

  v_dept := upper(coalesce(nullif(btrim(new.dept_code), ''), 'SER'));
  -- Bangkok, not UTC: a case opened at 1am on the 1st belongs to the month the
  -- person opening it is living in, not the one the server is.
  v_period := to_char(
    (coalesce(new.case_date, now()) at time zone 'Asia/Bangkok'), 'MMYY'
  );

  insert into public.case_code_counters (org_id, dept, period, last_no)
  values (new.org_id, v_dept, v_period, 1)
  on conflict (org_id, dept, period)
    do update set last_no = case_code_counters.last_no + 1
  returning last_no into v_no;

  new.dept_code := v_dept;
  new.code := v_dept || '-' || v_period || '-' || lpad(v_no::text, 5, '0');
  return new;
end;
$$;

create or replace function public.assign_contract_no()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dept   text;
  v_period text;
  v_no     integer;
begin
  if new.contract_no is not null and btrim(new.contract_no) <> '' then
    return new;
  end if;

  -- The board a contract runs on is the department that owns it.
  v_dept := upper(coalesce(nullif(btrim(new.board_key), ''), 'SER'));
  -- start_date is a date, so no timezone to get wrong; a contract with no start
  -- yet belongs to the year it is being written in, read in Bangkok.
  v_period := to_char(
    coalesce(new.start_date, (now() at time zone 'Asia/Bangkok')::date), 'YYYY'
  );

  insert into public.contract_no_counters (org_id, dept, period, last_no)
  values (new.org_id, v_dept, v_period, 1)
  on conflict (org_id, dept, period)
    do update set last_no = contract_no_counters.last_no + 1
  returning last_no into v_no;

  -- Four digits by agreement; a ten-thousandth contract in one year is not a
  -- numbering problem, so it is left blank rather than silently widened.
  if v_no > 9999 then
    return new;
  end if;

  new.contract_no := v_dept || '-' || v_period || '-' || lpad(v_no::text, 4, '0');
  return new;
end;
$$;

-- Renamed in place rather than copied and removed: when this ran nothing was
-- filed under SER yet, so no SER row can collide with a renamed one.

-- Counters: SER takes over where MRD left off.
update public.case_code_counters set dept = 'SER' where dept = 'MRD';
update public.contract_no_counters set dept = 'SER' where dept = 'MRD';

-- Who owns the work. Codes and report numbers are deliberately left alone.
update public.cases set dept_code = 'SER' where dept_code = 'MRD';
update public.work_orders set board_key = 'SER' where board_key = 'MRD';
update public.service_contracts set board_key = 'SER' where board_key = 'MRD';

-- Board members.
update public.board_assignments
set board_key = 'SER'
where board_type = 'service' and board_key = 'MRD';
