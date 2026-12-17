-- ============================================================================
--  0069 — Reminders to technicians before a job's appointment
--
--  A job about to start reminds its technicians three times: 15, 10 and 5
--  minutes before its เวลาไป (src/app/api/cron/job-reminders). One row is one
--  reminder already sent, so a reminder is never sent twice, even if the clock
--  that runs the check fires twice in the same minute: the row is written
--  first, and only whoever writes it sends.
--
--  scheduled_start is part of the key: when a job's appointment moves, the
--  reminders for the new time are not yet sent, and go out again.
--
--  Written and read by the server only (service-role key), so no policy lets
--  a signed-in user at it. Safe to re-run.
-- ============================================================================

create table if not exists public.work_order_reminders (
  id              uuid primary key default gen_random_uuid(),
  work_order_id   uuid not null references public.work_orders(id) on delete cascade,
  scheduled_start timestamptz not null,
  minutes_before  smallint not null,
  sent_at         timestamptz not null default now(),
  unique (work_order_id, scheduled_start, minutes_before)
);

alter table public.work_order_reminders enable row level security;

-- Finding the jobs due a reminder reads work_orders by scheduled_start every
-- minute.
create index if not exists idx_work_orders_scheduled_start
  on public.work_orders(scheduled_start)
  where status in ('new', 'scheduled');
