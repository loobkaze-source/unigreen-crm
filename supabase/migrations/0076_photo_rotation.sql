-- Quarter turns clockwise a site photo is shown with, on top of standing it up
-- (see upright-img.tsx). Set with the ↻ button on the photo; the file itself
-- is never rewritten, so a stamped photo still matches its seal.
alter table public.work_order_photos
  add column if not exists rotation smallint not null default 0
  check (rotation between 0 and 3);
