-- ============================================================================
--  0074 — The record behind the QR on a stamped photo
--
--  A photo taken with the app's own camera carries a stamp: the time, the
--  place, who took it, for which job, and a QR code. The photo stays on the
--  technician's phone and is never sent here. What is kept is this row, and
--  the QR opens it at /v/<code>, so what a photo claims can be held against
--  what was recorded when the shutter was pressed.
--
--  That only means something if the people being checked cannot write it.
--  Members can read these rows and nothing else: no insert, update or delete,
--  not even through the API with their own login. The server writes them with
--  the service-role key, and taken_at is the database's clock, never the
--  phone's.
--
--  To tell an edited photo from the real one, the row also holds the photo's
--  fingerprint: the hash of the file, and the brightness of the picture over
--  a grid of small squares (src/lib/photo-seal.ts).
--
--  Deleting the job leaves the row, with the job code and site name as they
--  were. Safe to re-run.
-- ============================================================================

create table if not exists public.photo_stamps (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations(id) on delete cascade,
  -- What the QR and the line under it say. Random, so it cannot be guessed.
  code            text not null unique,
  work_order_id   uuid references public.work_orders(id) on delete set null,
  -- As printed on the photo, kept in words for when the records change.
  job_code        text not null,
  site_name       text,
  taken_by        uuid,
  taken_by_name   text not null,
  -- The server's clock, when the shutter was pressed.
  taken_at        timestamptz not null default now(),
  -- What the phone said the time was. Only ever a claim.
  device_at       timestamptz,
  lat             double precision check (lat between -90 and 90),
  lng             double precision check (lng between -180 and 180),
  accuracy_m      real,
  -- Where the site was on the map at that moment, when its link says.
  site_lat        double precision,
  site_lng        double precision,
  -- The fingerprint. The squares come with the shutter; the hash follows a
  -- moment later, once the stamp is on, and is null if the signal dropped.
  photo_w         integer not null,
  photo_h         integer not null,
  cells           text not null check (length(cells) <= 8192),
  sha256          text check (sha256 ~ '^[0-9a-f]{64}$')
);
create index if not exists idx_photo_stamps_org_time
  on public.photo_stamps(org_id, taken_at desc);
create index if not exists idx_photo_stamps_wo on public.photo_stamps(work_order_id);

alter table public.photo_stamps enable row level security;
drop policy if exists photo_stamps_member_read on public.photo_stamps;
create policy photo_stamps_member_read on public.photo_stamps for select to authenticated
  using (public.is_org_member(org_id));

-- Supabase grants new tables to these roles by default; take it back.
revoke all on public.photo_stamps from anon, authenticated;
grant select on public.photo_stamps to authenticated;
grant all on public.photo_stamps to service_role;
