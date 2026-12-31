-- ============================================================================
--  0094 — แชทภายใน: staff talk to each other inside the app.
--
--  chat_rooms     a talk between two people ('dm') or a named group.
--  chat_members   who is in it, and how far each has read.
--  chat_messages  what was said. The browser makes the id, so sending the same
--                 message again after a lost reply does not post it twice.
--
--  Only the members of a room can read it. That includes admins: there is no
--  way round it in the app. For the same reason these tables have NO audit
--  trigger: it would copy private messages into the log admins read.
--
--  The browser only reads the tables. Every write goes through a function
--  below, so nobody can post as someone else, add themselves to a room, or
--  move another member's read mark.
--
--  A message taken back stays as an empty row (deleted_at): realtime does not
--  apply row policies to DELETE, and the others should see that it was there.
--
--  Files live in the private bucket chat-files at <org>/<room>/<file>, and are
--  readable by the room's members only (not the whole org, as in 0058).
--
--  New objects only, so it can go before the deploy. Safe to re-run.
-- ============================================================================

create table if not exists public.chat_rooms (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations(id) on delete cascade,
  kind             text not null check (kind in ('dm', 'group')),
  name             text check (char_length(name) <= 80),
  -- The two user ids, smaller first: two people have one talk, not several.
  dm_key           text,
  created_by       uuid references public.profiles(id) on delete set null,
  created_at       timestamptz not null default now(),
  unique (org_id, dm_key),
  check ((kind = 'dm') = (dm_key is not null)),
  check (kind = 'dm' or btrim(coalesce(name, '')) <> '')
);
create index if not exists idx_chat_rooms_created_by on public.chat_rooms(created_by);

create table if not exists public.chat_members (
  room_id       uuid not null references public.chat_rooms(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  last_read_at  timestamptz not null default now(),
  joined_at     timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index if not exists idx_chat_members_user on public.chat_members(user_id);

create table if not exists public.chat_messages (
  id          uuid primary key,
  room_id     uuid not null references public.chat_rooms(id) on delete cascade,
  sender_id   uuid references public.profiles(id) on delete set null,
  body        text not null default '' check (char_length(body) <= 4000),
  file_path   text,
  file_name   text,
  file_type   text,
  created_at  timestamptz not null default clock_timestamp(),
  deleted_at  timestamptz,
  check (deleted_at is not null or btrim(body) <> '' or file_path is not null)
);
create index if not exists idx_chat_messages_room on public.chat_messages(room_id, created_at desc);
create index if not exists idx_chat_messages_sender on public.chat_messages(sender_id);

-- ---- Who may look -----------------------------------------------------------
-- SECURITY DEFINER: a policy on chat_members that read chat_members would
-- recurse. Someone taken out of the org loses their rooms with it.
create or replace function public.is_chat_member(_room uuid)
returns boolean language sql security definer set search_path = '' stable as $$
  select exists (
    select 1
      from public.chat_members m
      join public.chat_rooms r on r.id = m.room_id
     where m.room_id = _room and m.user_id = auth.uid()
       and public.is_org_member(r.org_id)
  );
$$;

-- For storage: is this object in a room of mine? Compared as text, so an odd
-- path is refused rather than an error.
create or replace function public.is_chat_file_mine(_name text)
returns boolean language sql security definer set search_path = '' stable as $$
  select exists (
    select 1
      from public.chat_members m
      join public.chat_rooms r on r.id = m.room_id
     where m.user_id = auth.uid()
       and _name like r.org_id::text || '/' || r.id::text || '/%'
       and public.is_org_member(r.org_id)
  );
$$;

alter table public.chat_rooms    enable row level security;
alter table public.chat_members  enable row level security;
alter table public.chat_messages enable row level security;

drop policy if exists chat_rooms_read on public.chat_rooms;
create policy chat_rooms_read on public.chat_rooms for select to authenticated
  using (public.is_chat_member(id));
drop policy if exists chat_members_read on public.chat_members;
create policy chat_members_read on public.chat_members for select to authenticated
  using (public.is_chat_member(room_id));
drop policy if exists chat_messages_read on public.chat_messages;
create policy chat_messages_read on public.chat_messages for select to authenticated
  using (public.is_chat_member(room_id));

revoke all on public.chat_rooms, public.chat_members, public.chat_messages from anon, authenticated;
grant select on public.chat_rooms, public.chat_members, public.chat_messages to authenticated;

-- ---- Rooms ------------------------------------------------------------------
create or replace function public.chat_open_dm(p_other uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_me   uuid := auth.uid();
  v_org  uuid;
  v_key  text;
  v_room uuid;
begin
  if p_other = v_me then raise exception 'คุยกับตัวเองไม่ได้'; end if;
  select a.org_id into v_org
    from public.organization_members a
    join public.organization_members b on b.org_id = a.org_id and b.user_id = p_other
   where a.user_id = v_me
   order by a.created_at
   limit 1;
  if v_org is null then raise exception 'ไม่พบผู้ใช้นี้'; end if;

  v_key := least(v_me::text, p_other::text) || ':' || greatest(v_me::text, p_other::text);
  insert into public.chat_rooms (org_id, kind, dm_key, created_by)
  values (v_org, 'dm', v_key, v_me)
  on conflict (org_id, dm_key) do nothing;
  select id into v_room from public.chat_rooms where org_id = v_org and dm_key = v_key;
  insert into public.chat_members (room_id, user_id)
  values (v_room, v_me), (v_room, p_other)
  on conflict do nothing;
  return v_room;
end;
$$;

create or replace function public.chat_create_group(p_name text, p_users uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_me   uuid := auth.uid();
  v_org  uuid;
  v_room uuid;
begin
  if btrim(coalesce(p_name, '')) = '' then raise exception 'กรุณาตั้งชื่อกลุ่ม'; end if;
  select org_id into v_org from public.organization_members
   where user_id = v_me order by created_at limit 1;
  if v_org is null then raise exception 'ไม่พบพื้นที่ทำงาน'; end if;
  insert into public.chat_rooms (org_id, kind, name, created_by)
  values (v_org, 'group', btrim(p_name), v_me)
  returning id into v_room;
  insert into public.chat_members (room_id, user_id)
  select v_room, o.user_id from public.organization_members o
   where o.org_id = v_org and (o.user_id = v_me or o.user_id = any(p_users))
  on conflict do nothing;
  return v_room;
end;
$$;

-- Any member may add people. They see the whole talk, with nothing unread.
create or replace function public.chat_add_members(p_room uuid, p_users uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_chat_member(p_room) then raise exception 'ไม่พบห้องแชท'; end if;
  insert into public.chat_members (room_id, user_id)
  select r.id, o.user_id
    from public.chat_rooms r
    join public.organization_members o on o.org_id = r.org_id and o.user_id = any(p_users)
   where r.id = p_room and r.kind = 'group'
  on conflict do nothing;
end;
$$;

create or replace function public.chat_rename(p_room uuid, p_name text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_chat_member(p_room) then raise exception 'ไม่พบห้องแชท'; end if;
  if btrim(coalesce(p_name, '')) = '' then raise exception 'กรุณาตั้งชื่อกลุ่ม'; end if;
  update public.chat_rooms set name = btrim(p_name) where id = p_room and kind = 'group';
end;
$$;

create or replace function public.chat_leave(p_room uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.chat_members m
   using public.chat_rooms r
   where r.id = m.room_id and r.kind = 'group'
     and m.room_id = p_room and m.user_id = auth.uid();
$$;

-- ---- Messages ---------------------------------------------------------------
create or replace function public.chat_send(
  p_id uuid, p_room uuid, p_body text,
  p_file_path text default null, p_file_name text default null, p_file_type text default null
)
returns setof public.chat_messages language plpgsql security definer set search_path = '' as $$
declare
  v_me  uuid := auth.uid();
  v_org uuid;
  v_at  timestamptz;
begin
  if not public.is_chat_member(p_room) then raise exception 'ไม่พบห้องแชท'; end if;
  select org_id into v_org from public.chat_rooms where id = p_room;
  if p_file_path is not null
     and p_file_path !~ ('^' || v_org || '/' || p_room || '/[^/]+$') then
    raise exception 'ไฟล์แนบไม่ถูกต้อง';
  end if;

  insert into public.chat_messages (id, room_id, sender_id, body, file_path, file_name, file_type)
  values (p_id, p_room, v_me, btrim(coalesce(p_body, ''), E' \t\r\n'), p_file_path, left(p_file_name, 200), left(p_file_type, 100))
  on conflict (id) do nothing
  returning created_at into v_at;
  -- Nothing inserted: this one had already arrived. Say so by returning no row.
  if v_at is null then return; end if;

  update public.chat_members set last_read_at = greatest(last_read_at, v_at)
   where room_id = p_room and user_id = v_me;
  return query select * from public.chat_messages where id = p_id;
end;
$$;

-- Takes back one's own message. Returns the path of its file, to be removed.
create or replace function public.chat_unsend(p_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_path text;
begin
  select file_path into v_path from public.chat_messages
   where id = p_id and sender_id = auth.uid() and deleted_at is null
     and public.is_chat_member(room_id)
   for update;
  if not found then raise exception 'ลบข้อความนี้ไม่ได้'; end if;
  update public.chat_messages
     set deleted_at = now(), body = '', file_path = null, file_name = null, file_type = null
   where id = p_id;
  return v_path;
end;
$$;

-- Read up to this message. Only ever moves forward.
create or replace function public.chat_mark_read(p_message uuid)
returns void language sql security definer set search_path = '' as $$
  update public.chat_members m
     set last_read_at = g.created_at
    from public.chat_messages g
   where g.id = p_message and m.room_id = g.room_id
     and m.user_id = auth.uid() and m.last_read_at < g.created_at;
$$;

-- ---- The list of rooms ------------------------------------------------------
create or replace function public.chat_inbox()
returns table (
  id uuid, org_id uuid, kind text, name text, created_at timestamptz,
  members jsonb, unread int,
  last_at timestamptz, last_sender uuid, last_body text, last_file_type text, last_deleted boolean
)
language sql security definer set search_path = '' stable as $$
  select r.id, r.org_id, r.kind, r.name, r.created_at,
         (select jsonb_agg(jsonb_build_object('id', x.user_id, 'read', x.last_read_at) order by x.joined_at)
            from public.chat_members x where x.room_id = r.id),
         (select count(*)::int from public.chat_messages u
           where u.room_id = r.id and u.created_at > me.last_read_at
             and u.sender_id is distinct from me.user_id and u.deleted_at is null),
         l.created_at, l.sender_id, left(l.body, 200),
         case when l.file_path is not null then coalesce(l.file_type, '') end,
         l.deleted_at is not null
    from public.chat_members me
    join public.chat_rooms r on r.id = me.room_id
    left join lateral (
      select * from public.chat_messages c
       where c.room_id = r.id order by c.created_at desc limit 1
    ) l on true
   where me.user_id = auth.uid() and public.is_org_member(r.org_id)
   order by coalesce(l.created_at, r.created_at) desc;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'is_chat_member(uuid)', 'is_chat_file_mine(text)', 'chat_open_dm(uuid)',
    'chat_create_group(text, uuid[])', 'chat_add_members(uuid, uuid[])', 'chat_rename(uuid, text)',
    'chat_leave(uuid)', 'chat_send(uuid, uuid, text, text, text, text)', 'chat_unsend(uuid)',
    'chat_mark_read(uuid)', 'chat_inbox()'
  ] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;

-- ---- Files ------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-files', 'chat-files', false, 20971520)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

-- No update or delete: a sent file is removed by the server, with its message.
drop policy if exists "chat_files_read" on storage.objects;
create policy "chat_files_read" on storage.objects for select to authenticated
  using (bucket_id = 'chat-files' and public.is_chat_file_mine(name));
drop policy if exists "chat_files_insert" on storage.objects;
create policy "chat_files_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-files' and public.is_chat_file_mine(name));

-- ---- Realtime (honours the select policies above) ---------------------------
do $$ begin
  alter publication supabase_realtime add table public.chat_messages;
exception when duplicate_object then null; when undefined_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.chat_members;
exception when duplicate_object then null; when undefined_object then null; end $$;
