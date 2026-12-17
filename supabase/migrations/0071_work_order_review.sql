-- A job the technician has closed waits for an admin or dispatcher before it is done.
--
-- ปิดงาน on site now lands the job in 'review' (ตรวจสอบ); an admin or dispatcher looks it
-- over and moves it to 'completed' (เสร็จสิ้น). completed_at is still stamped
-- when the technician closes it, since that is when the work finished.
alter type public.work_order_status add value if not exists 'review' before 'completed';

-- A case whose jobs are all signed off (เสร็จสิ้น) waits at ตรวจสอบ for
-- someone to close it.
alter type public.case_status add value if not exists 'review' before 'closed';
