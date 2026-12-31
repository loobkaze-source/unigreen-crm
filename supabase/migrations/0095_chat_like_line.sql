-- ============================================================================
--  0095 — แชทแบบ LINE: stickers, GIFs, replies, reactions, pin and mute.
--
--  A message may be a sticker ("kobu/07", a picture of the app's own, see
--  src/lib/stickers.ts) or a GIPHY picture (its id only: GIPHY forbids keeping
--  copies). Neither holds a web address, so nobody can post one from elsewhere.
--
--  chat_reactions holds one mark per person per message. Taking it back leaves
--  an empty one: realtime does not apply row policies to DELETE.
--
--  chat_send keeps its name with new parameters that may be left out, and
--  chat_inbox only gains columns, so the app before this one keeps working:
--  run it before the deploy. Safe to re-run.
-- ============================================================================

alter table public.chat_messages
  add column if not exists sticker  text check (sticker ~ '^[a-z]+/[0-9]{2}$'),
  add column if not exists gif      text check (gif ~ '^[A-Za-z0-9]{4,40}$'),
  add column if not exists reply_to uuid references public.chat_messages(id) on delete set null;
create index if not exists idx_chat_messages_reply on public.chat_messages(reply_to) where reply_to is not null;

alter table public.chat_messages drop constraint if exists chat_messages_check;
alter table public.chat_messages drop constraint if exists chat_messages_not_empty;
alter table public.chat_messages add constraint chat_messages_not_empty check (
  deleted_at is not null or btrim(body) <> '' or file_path is not null or sticker is not null or gif is not null
);

alter table public.chat_members
  add column if not exists muted  boolean not null default false,
  add column if not exists pinned boolean not null default false;

-- Whether someone has muted a room is theirs to know, so not every column.
revoke select on public.chat_members from authenticated;
grant select (room_id, user_id, last_read_at, joined_at) on public.chat_members to authenticated;

create table if not exists public.chat_reactions (
  message_id  uuid not null references public.chat_messages(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  room_id     uuid not null references public.chat_rooms(id) on delete cascade,
  emoji       text not null check (char_length(emoji) <= 8),
  primary key (message_id, user_id)
);
create index if not exists idx_chat_reactions_user on public.chat_reactions(user_id);
create index if not exists idx_chat_reactions_room on public.chat_reactions(room_id);
alter table public.chat_reactions enable row level security;
drop policy if exists chat_reactions_read on public.chat_reactions;
create policy chat_reactions_read on public.chat_reactions for select to authenticated
  using (public.is_chat_member(room_id));
revoke all on public.chat_reactions from anon, authenticated;
grant select on public.chat_reactions to authenticated;

drop function if exists public.chat_send(uuid, uuid, text, text, text, text);
create or replace function public.chat_send(
  p_id uuid, p_room uuid, p_body text,
  p_file_path text default null, p_file_name text default null, p_file_type text default null,
  p_sticker text default null, p_gif text default null, p_reply uuid default null
)
returns setof public.chat_messages language plpgsql security definer set search_path = '' as $$
declare
  v_me    uuid := auth.uid();
  v_org   uuid;
  v_at    timestamptz;
  v_reply uuid;
begin
  if not public.is_chat_member(p_room) then raise exception 'ไม่พบห้องแชท'; end if;
  select org_id into v_org from public.chat_rooms where id = p_room;
  if p_file_path is not null
     and p_file_path !~ ('^' || v_org || '/' || p_room || '/[^/]+$') then
    raise exception 'ไฟล์แนบไม่ถูกต้อง';
  end if;
  -- An answer to something in another room is sent as a plain message.
  select id into v_reply from public.chat_messages where id = p_reply and room_id = p_room;

  insert into public.chat_messages (id, room_id, sender_id, body, file_path, file_name, file_type, sticker, gif, reply_to)
  values (p_id, p_room, v_me, btrim(coalesce(p_body, ''), E' \t\r\n'), p_file_path, left(p_file_name, 200), left(p_file_type, 100), p_sticker, p_gif, v_reply)
  on conflict (id) do nothing
  returning created_at into v_at;
  -- Nothing inserted: this one had already arrived. Say so by returning no row.
  if v_at is null then return; end if;

  update public.chat_members set last_read_at = greatest(last_read_at, v_at)
   where room_id = p_room and user_id = v_me;
  return query select * from public.chat_messages where id = p_id;
end;
$$;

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
     set deleted_at = now(), body = '', file_path = null, file_name = null, file_type = null,
         sticker = null, gif = null, reply_to = null
   where id = p_id;
  return v_path;
end;
$$;

-- One's own mark on a message; '' takes it back.
create or replace function public.chat_react(p_message uuid, p_emoji text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_room uuid;
begin
  select room_id into v_room from public.chat_messages where id = p_message and deleted_at is null;
  if v_room is null or not public.is_chat_member(v_room) then raise exception 'ไม่พบข้อความ'; end if;
  insert into public.chat_reactions (message_id, user_id, room_id, emoji)
  values (p_message, auth.uid(), v_room, coalesce(p_emoji, ''))
  on conflict (message_id, user_id) do update set emoji = excluded.emoji;
end;
$$;

-- One's own settings for a room.
create or replace function public.chat_set_room(p_room uuid, p_muted boolean, p_pinned boolean)
returns void language sql security definer set search_path = '' as $$
  update public.chat_members set muted = coalesce(p_muted, muted), pinned = coalesce(p_pinned, pinned)
   where room_id = p_room and user_id = auth.uid();
$$;

drop function if exists public.chat_inbox();
create or replace function public.chat_inbox()
returns table (
  id uuid, org_id uuid, kind text, name text, created_at timestamptz,
  members jsonb, unread int, muted boolean, pinned boolean,
  last_at timestamptz, last_sender uuid, last_body text, last_file_type text, last_deleted boolean,
  last_sticker boolean, last_gif boolean
)
language sql security definer set search_path = '' stable as $$
  select r.id, r.org_id, r.kind, r.name, r.created_at,
         (select jsonb_agg(jsonb_build_object('id', x.user_id, 'read', x.last_read_at) order by x.joined_at)
            from public.chat_members x where x.room_id = r.id),
         (select count(*)::int from public.chat_messages u
           where u.room_id = r.id and u.created_at > me.last_read_at
             and u.sender_id is distinct from me.user_id and u.deleted_at is null),
         me.muted, me.pinned,
         l.created_at, l.sender_id, left(l.body, 200),
         case when l.file_path is not null then coalesce(l.file_type, '') end,
         l.deleted_at is not null, l.sticker is not null, l.gif is not null
    from public.chat_members me
    join public.chat_rooms r on r.id = me.room_id
    left join lateral (
      select * from public.chat_messages c
       where c.room_id = r.id order by c.created_at desc limit 1
    ) l on true
   where me.user_id = auth.uid() and public.is_org_member(r.org_id)
   order by me.pinned desc, coalesce(l.created_at, r.created_at) desc;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'chat_send(uuid, uuid, text, text, text, text, text, text, uuid)', 'chat_unsend(uuid)',
    'chat_react(uuid, text)', 'chat_set_room(uuid, boolean, boolean)', 'chat_inbox()'
  ] loop
    execute 'revoke all on function public.' || f || ' from public, anon';
    execute 'grant execute on function public.' || f || ' to authenticated';
  end loop;
end $$;

do $$ begin
  alter publication supabase_realtime add table public.chat_reactions;
exception when duplicate_object then null; when undefined_object then null; end $$;

notify pgrst, 'reload schema';
