-- ============================================================================
--  0070 — The notification bell
--
--  Every notice the app sends a user (src/lib/push.ts) is also kept here, so
--  it shows under the bell at the top of the screen whether or not the user
--  has a phone that takes push notifications: a dispatcher at a desk sees
--  that a technician declined a job, or has not accepted one about to start.
--
--  `tag` works as it does on the phone: a newer notice with the same tag
--  replaces the older one (and is unread again) instead of piling up, so
--  three reminders about one job are one line. Notices without a tag stack.
--  Postgres treats nulls as distinct, so (user_id, tag) only binds tagged ones.
--
--  A user reads, marks read and clears only their own. Rows are written by
--  the server (service-role key). In the realtime publication so the bell
--  updates without a reload; realtime honours the select policy.
--  Safe to re-run.
-- ============================================================================

create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  title       text not null,
  body        text not null default '',
  url         text not null default '/',
  tag         text,
  urgent      boolean not null default false,
  read_at     timestamptz,
  created_at  timestamptz not null default now(),
  unique (user_id, tag)
);
create index if not exists idx_notifications_user
  on public.notifications(user_id, created_at desc);

alter table public.notifications enable row level security;
drop policy if exists notifications_own_select on public.notifications;
create policy notifications_own_select on public.notifications for select to authenticated
  using (user_id = auth.uid());
drop policy if exists notifications_own_update on public.notifications;
create policy notifications_own_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists notifications_own_delete on public.notifications;
create policy notifications_own_delete on public.notifications for delete to authenticated
  using (user_id = auth.uid());
grant select, update, delete on public.notifications to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null; when undefined_object then null; end $$;
