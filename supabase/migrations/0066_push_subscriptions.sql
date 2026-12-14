-- ============================================================================
--  0066 — Push notifications to technicians' phones
--
--  One row is one browser (a phone with the app on its home screen, usually)
--  that has said yes to notifications for one user. A user with two phones
--  has two rows. The endpoint is the push service's address for that browser,
--  and p256dh/auth are the keys a message to it is encrypted with.
--
--  Unlike the rest of the schema, a row is readable only by its own user:
--  the keys let anyone who holds them write to that phone. The server sends
--  with the service-role key, which is not bound by these policies.
--
--  Signing in as someone else on the same phone takes the endpoint over
--  (the upsert in the app replaces user_id), so a phone only ever rings for
--  the person last signed in on it. Safe to re-run.
-- ============================================================================

create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.organizations(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now()
);
create index if not exists idx_push_subscriptions_user
  on public.push_subscriptions(user_id);

alter table public.push_subscriptions enable row level security;
drop policy if exists push_subscriptions_own on public.push_subscriptions;
create policy push_subscriptions_own on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.is_org_member(org_id));
grant select, insert, update, delete on public.push_subscriptions to authenticated;
