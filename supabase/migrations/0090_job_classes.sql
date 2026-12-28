-- 0090: A job can be several kinds at once: an installation that is also
-- tested, commissioned and calibrated.
--
-- job_classes holds the set, as work_kinds does for the service report.
-- job_class stays, pointing at the first of them, so the app as deployed before
-- this keeps working. Must go before the deploy: the app reads the new column.
-- Safe to run more than once, and the last UPDATE is worth running again right
-- after the deploy, for jobs saved by the old app in between.
alter table public.work_orders
  add column if not exists job_classes text[] not null default '{}';

alter table public.work_orders drop constraint if exists work_orders_job_class_chk;
alter table public.work_orders
  add constraint work_orders_job_class_chk check (
    job_class is null
    or job_class in ('CM', 'PM', 'INSTALL', 'TESTING', 'COMMISSIONING', 'CALIBRATION')
  );
alter table public.work_orders drop constraint if exists work_orders_job_classes_chk;
alter table public.work_orders
  add constraint work_orders_job_classes_chk check (
    job_classes <@ array['CM', 'PM', 'INSTALL', 'TESTING', 'COMMISSIONING', 'CALIBRATION']::text[]
  );

-- Copying a value across is not an edit: without this every job would gain a
-- history entry and a new updated_at.
alter table public.work_orders disable trigger audit_work_orders;
alter table public.work_orders disable trigger set_updated_at;
update public.work_orders
   set job_classes = array[job_class]
 where job_class is not null and job_classes = '{}';
alter table public.work_orders enable trigger audit_work_orders;
alter table public.work_orders enable trigger set_updated_at;
