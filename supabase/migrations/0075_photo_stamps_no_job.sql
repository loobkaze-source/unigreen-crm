-- 0075 — A stamped photo belongs to no job.
--
-- The camera opens straight away, without picking a job first, so the job and
-- site a photo was filed under, and the site's place on the map, are gone from
-- its record. No photo had been taken when this was written. Safe to re-run.

drop index if exists public.idx_photo_stamps_wo;
alter table public.photo_stamps
  drop column if exists work_order_id,
  drop column if exists job_code,
  drop column if exists site_name,
  drop column if exists site_lat,
  drop column if exists site_lng;
