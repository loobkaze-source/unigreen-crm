-- A job its technician turned down shows as ปฏิเสธงาน until someone else is
-- given it, so the dispatcher can filter for the jobs that need a new person.
-- Giving it to a technician moves it back to scheduled (or new, with no time).
alter type public.work_order_status add value if not exists 'declined' before 'in_progress';
