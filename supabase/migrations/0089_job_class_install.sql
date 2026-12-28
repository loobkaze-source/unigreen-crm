-- 0089: A job can be an installation, not only CM or PM.
--
-- work_orders.job_class takes a third value, 'INSTALL' (งานติดตั้ง). Existing
-- rows are left as they are. Must go before the deploy: the app writes the new
-- value. Safe to run more than once.
alter table public.work_orders drop constraint if exists work_orders_job_class_chk;
alter table public.work_orders
  add constraint work_orders_job_class_chk
  check (job_class is null or job_class in ('CM', 'PM', 'INSTALL'));
