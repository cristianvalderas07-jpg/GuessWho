-- =====================================================================
-- GUESS WHO? ARCADE ONLINE: database, security rules and game server
-- =====================================================================
-- Run this once in the Supabase SQL Editor (or with `supabase db push`).
--
-- Security model
--   * Browsers never write to any table. Every change goes through the
--     gw_* functions below. They run on the server, read the caller's
--     identity from their sign-in token (auth.uid()), check room membership,
--     whose turn it is and the match phase, then make the change.
--   * Secret characters and eliminations live in player_private_state.
--     Row Level Security lets a player read only their own row, and no
--     function ever returns the opponent's row before the match is over.
--   * Live updates carry only a version number ("something changed"),
--     on a private channel that only the two room members may join.
--     Each browser then asks gw_sync for its own view of the room.
--   * No service-role key is needed anywhere.
-- =====================================================================

create schema if not exists gw_private;
revoke all on schema gw_private from public, anon;
grant usage on schema gw_private to authenticated;

-- ---------------------------------------------------------------------
-- Characters (must match CAST in script.js)
-- ---------------------------------------------------------------------
create or replace function gw_private.characters()
returns table (id text, gender text)
language sql immutable set search_path = '' as $$
  values
    ('lamine-yamal','m'),('lionel-messi','m'),('bad-bunny','m'),('rauw-alejandro','m'),
    ('donald-trump','m'),('hamzah-el-emad','m'),('martin-andrijasevic','m'),('pedro-sanchez','m'),
    ('kylian-mbappe','m'),('rosalia','f'),('olivia-rodrigo','f'),('sydney-sweeney','f'),
    ('taylor-swift','f'),('stevie-nicks','f'),('isabella-i-of-castile','f'),('penelope-cruz','f'),
    ('young-miko','f'),('charli-xcx','f'),('cristiano-ronaldo','m'),('barack-obama','m'),
    ('dwayne-johnson','m'),('mrbeast','m'),('harry-styles','m'),('tom-holland','m'),
    ('beyonce','f'),('rihanna','f'),('zendaya','f'),('billie-eilish','f'),('shakira','f'),('jenna-ortega','f')
$$;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table if not exists public.game_rooms (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z]{3,8}-[A-Z2-9]{4}$'),
  status      text not null default 'waiting' check (status in ('waiting','active','closed')),
  created_by  uuid not null,
  version     bigint not null default 1,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists game_rooms_created_by_idx on public.game_rooms (created_by, created_at);

create table if not exists public.room_players (
  room_id     uuid not null references public.game_rooms (id) on delete cascade,
  seat        smallint not null check (seat in (1,2)),
  user_id     uuid not null,
  name        text not null check (char_length(name) between 1 and 12),
  ready       boolean not null default false,
  setup_done  boolean not null default false,
  joined_at   timestamptz not null default now(),
  last_seen   timestamptz not null default now(),
  left_at     timestamptz,
  primary key (room_id, seat),
  unique (room_id, user_id)
);
create index if not exists room_players_user_idx on public.room_players (user_id);

create table if not exists public.game_public_state (
  room_id           uuid primary key references public.game_rooms (id) on delete cascade,
  match_no          int not null default 0,
  phase             text not null default 'lobby' check (phase in ('lobby','setup','playing','finished')),
  board_order       text[],
  first_seat        smallint check (first_seat in (1,2)),
  current_seat      smallint check (current_seat in (1,2)),
  turn_no           int not null default 0,
  pending_question  bigint,
  winner_seat       smallint check (winner_seat in (1,2)),
  result            jsonb,          -- filled only when a match has ended
  started_at        timestamptz,
  ended_at          timestamptz
);

create table if not exists public.player_private_state (
  room_id     uuid not null,
  seat        smallint not null,
  user_id     uuid not null,
  match_no    int not null,
  secret      text not null,
  eliminated  text[] not null default '{}',
  elim_seq    bigint not null default 0,
  updated_at  timestamptz not null default now(),
  primary key (room_id, seat),
  foreign key (room_id, seat) references public.room_players (room_id, seat) on delete cascade
);
create index if not exists player_private_state_user_idx on public.player_private_state (user_id);

create table if not exists public.game_questions (
  id           bigint generated always as identity primary key,
  room_id      uuid not null references public.game_rooms (id) on delete cascade,
  match_no     int not null,
  round        int not null,
  asker_seat   smallint not null check (asker_seat in (1,2)),
  question     text not null check (char_length(question) between 1 and 120),
  answer       boolean,
  client_key   uuid not null,
  asked_at     timestamptz not null default now(),
  answered_at  timestamptz,
  unique (room_id, client_key)
);
create index if not exists game_questions_room_idx on public.game_questions (room_id, match_no, id);

create table if not exists public.game_history (
  id                bigint generated always as identity primary key,
  room_id           uuid not null references public.game_rooms (id) on delete cascade,
  match_no          int not null,
  winner_seat       smallint not null,
  winner_name       text not null,
  loser_name        text not null,
  rounds            int not null,
  questions         int not null,
  winner_questions  int not null,
  ending            text not null check (ending in ('correct_guess','wrong_guess','left','timeout')),
  guessed           text,
  secrets           jsonb not null,
  duration_secs     int,
  ended_at          timestamptz not null default now(),
  unique (room_id, match_no)
);

-- ---------------------------------------------------------------------
-- Row Level Security: browsers may only READ, and only their own rooms.
-- Nothing is writable directly; there are no insert/update/delete policies.
-- ---------------------------------------------------------------------
alter table public.game_rooms           enable row level security;
alter table public.room_players         enable row level security;
alter table public.game_public_state    enable row level security;
alter table public.player_private_state enable row level security;
alter table public.game_questions       enable row level security;
alter table public.game_history         enable row level security;

revoke all on public.game_rooms, public.room_players, public.game_public_state,
              public.player_private_state, public.game_questions, public.game_history
  from public, anon, authenticated;

create or replace function gw_private.is_member(p_room uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.room_players
    where room_id = p_room and user_id = (select auth.uid()) and left_at is null)
$$;
revoke all on function gw_private.is_member(uuid) from public, anon;
grant execute on function gw_private.is_member(uuid) to authenticated;

grant select on public.game_rooms, public.game_public_state, public.game_questions, public.game_history,
                public.player_private_state to authenticated;
grant select (room_id, seat, name, ready, setup_done, last_seen, left_at) on public.room_players to authenticated;

drop policy if exists "members read room"      on public.game_rooms;
drop policy if exists "members read players"   on public.room_players;
drop policy if exists "members read state"     on public.game_public_state;
drop policy if exists "owner reads own private" on public.player_private_state;
drop policy if exists "members read questions" on public.game_questions;
drop policy if exists "members read history"   on public.game_history;
create policy "members read room"       on public.game_rooms           for select to authenticated using (gw_private.is_member(id));
create policy "members read players"    on public.room_players         for select to authenticated using (gw_private.is_member(room_id));
create policy "members read state"      on public.game_public_state    for select to authenticated using (gw_private.is_member(room_id));
create policy "owner reads own private" on public.player_private_state for select to authenticated using (user_id = (select auth.uid()));
create policy "members read questions"  on public.game_questions       for select to authenticated using (gw_private.is_member(room_id));
create policy "members read history"    on public.game_history         for select to authenticated using (gw_private.is_member(room_id));

-- ---------------------------------------------------------------------
-- Realtime: private channel "gw-room:<room id>", members only.
-- Members may listen (broadcast + presence) and announce their own presence.
-- Nobody may send broadcasts from a browser; only the database does.
-- ---------------------------------------------------------------------
create or replace function gw_private.is_member_topic(p_topic text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if p_topic is null or p_topic !~ '^gw-room:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return gw_private.is_member(substr(p_topic, 9)::uuid);
end $$;
revoke all on function gw_private.is_member_topic(text) from public, anon;
grant execute on function gw_private.is_member_topic(text) to authenticated;

drop policy if exists "gw room members listen" on realtime.messages;
drop policy if exists "gw room members presence" on realtime.messages;
create policy "gw room members listen" on realtime.messages for select to authenticated
  using (realtime.messages.extension in ('broadcast','presence') and gw_private.is_member_topic((select realtime.topic())));
create policy "gw room members presence" on realtime.messages for insert to authenticated
  with check (realtime.messages.extension = 'presence' and gw_private.is_member_topic((select realtime.topic())));

-- ---------------------------------------------------------------------
-- Internal helpers (not callable from browsers)
-- ---------------------------------------------------------------------
create or replace function gw_private.fail(p_code text) returns void
language plpgsql set search_path = '' as $$
begin raise exception 'GW:%', p_code using errcode = 'P0001'; end $$;

create or replace function gw_private.uid() returns uuid
language plpgsql stable set search_path = '' as $$
declare u uuid := auth.uid();
begin
  if u is null then perform gw_private.fail('NOT_SIGNED_IN'); end if;
  return u;
end $$;

create or replace function gw_private.clean_name(p_name text) returns text
language plpgsql immutable set search_path = '' as $$
declare n text := upper(btrim(regexp_replace(coalesce(p_name,''), '[[:cntrl:]]', '', 'g')));
begin
  n := left(n, 12);
  if n = '' then perform gw_private.fail('NAME_REQUIRED'); end if;
  return n;
end $$;

-- Bumps the room version and tells both browsers "something changed".
create or replace function gw_private.touch(p_room uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  update public.game_rooms set version = version + 1, updated_at = now() where id = p_room returning version into v;
  begin
    perform realtime.send(jsonb_build_object('v', v), 'changed', 'gw-room:' || p_room::text, true);
  exception when others then
    null;   -- live push is a speed-up only; browsers also poll gw_sync
  end;
  return v;
end $$;

-- Caller's seat in an open room, locking the room's game state for the rest
-- of the transaction so two requests can never interleave.
create or replace function gw_private.my_seat(p_room uuid, p_lock boolean default true) returns smallint
language plpgsql security definer set search_path = '' as $$
declare s smallint;
begin
  select seat into s from public.room_players
   where room_id = p_room and user_id = gw_private.uid() and left_at is null;
  if s is null then perform gw_private.fail('NOT_IN_ROOM'); end if;
  if p_lock then perform 1 from public.game_public_state where room_id = p_room for update; end if;
  return s;
end $$;

-- Board order: uniform shuffle, retried until no 3 of the same gender sit in a
-- row (reading order) and every column of 6 has both genders.
create or replace function gw_private.board_order() returns text[]
language plpgsql volatile set search_path = '' as $$
declare o text[]; g text[]; ok boolean; i int; c int; tries int := 0;
begin
  loop
    tries := tries + 1;
    select array_agg(id order by r), array_agg(gender order by r) into o, g
      from (select id, gender, gen_random_uuid() as r from gw_private.characters()) s;
    ok := true;
    for i in 3..array_length(o,1) loop
      if g[i] = g[i-1] and g[i] = g[i-2] then ok := false; exit; end if;
    end loop;
    if ok then
      for c in 1..6 loop
        if (select count(distinct g[k]) from generate_series(c, 30, 6) k) < 2 then ok := false; exit; end if;
      end loop;
    end if;
    if ok then return o; end if;
    if tries > 20000 then raise exception 'board shuffle failed'; end if;
  end loop;
end $$;

create or replace function gw_private.start_match(p_room uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare prev text[]; picks text[]; m int;
begin
  select coalesce(array_agg(secret), '{}') into prev from public.player_private_state where room_id = p_room;
  -- two different secrets, avoiding last match's pair when possible
  select array_agg(id) into picks from (
    select id from gw_private.characters() where id <> all(prev) order by gen_random_uuid() limit 2) s;
  update public.game_public_state
     set match_no = match_no + 1, phase = 'setup', board_order = gw_private.board_order(),
         first_seat = null, current_seat = null, turn_no = 0, pending_question = null,
         winner_seat = null, result = null, started_at = now(), ended_at = null
   where room_id = p_room returning match_no into m;
  update public.room_players set ready = false, setup_done = false where room_id = p_room;
  insert into public.player_private_state (room_id, seat, user_id, match_no, secret, eliminated, elim_seq, updated_at)
    select p_room, rp.seat, rp.user_id, m, picks[rp.seat], '{}', 0, now()
      from public.room_players rp where rp.room_id = p_room
  on conflict (room_id, seat) do update
    set user_id = excluded.user_id, match_no = excluded.match_no, secret = excluded.secret,
        eliminated = '{}', elim_seq = 0, updated_at = now();
end $$;

create or replace function gw_private.finish(p_room uuid, p_winner smallint, p_ending text, p_guessed text)
returns void language plpgsql security definer set search_path = '' as $$
declare st public.game_public_state; s jsonb; wn text; ln text; q int; wq int;
begin
  select * into st from public.game_public_state where room_id = p_room;
  select jsonb_object_agg(seat::text, secret) into s from public.player_private_state where room_id = p_room and match_no = st.match_no;
  select name into wn from public.room_players where room_id = p_room and seat = p_winner;
  select name into ln from public.room_players where room_id = p_room and seat = 3 - p_winner;
  select count(*), count(*) filter (where asker_seat = p_winner) into q, wq
    from public.game_questions where room_id = p_room and match_no = st.match_no and answer is not null;
  update public.game_public_state
     set phase = 'finished', winner_seat = p_winner, current_seat = null, pending_question = null, ended_at = now(),
         result = jsonb_build_object('secrets', s, 'ending', p_ending, 'guessed', p_guessed,
                                     'guesser', case when p_ending in ('correct_guess','wrong_guess')
                                                     then case when p_ending = 'correct_guess' then p_winner else 3 - p_winner end end)
   where room_id = p_room;
  update public.room_players set ready = false where room_id = p_room;
  insert into public.game_history (room_id, match_no, winner_seat, winner_name, loser_name, rounds, questions,
                                   winner_questions, ending, guessed, secrets, duration_secs)
  values (p_room, st.match_no, p_winner, wn, ln, st.turn_no / 2 + 1, q, wq, p_ending, p_guessed, s,
          extract(epoch from now() - st.started_at)::int)
  on conflict (room_id, match_no) do nothing;
end $$;

-- The caller's view of a room. Public data for both, private data for the
-- caller only. The opponent's secret and eliminations are never included.
create or replace function gw_private.state_for(p_room uuid, p_seat smallint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.game_rooms; st public.game_public_state; mine public.player_private_state; out jsonb;
begin
  select * into r from public.game_rooms where id = p_room;
  select * into st from public.game_public_state where room_id = p_room;
  select * into mine from public.player_private_state where room_id = p_room and seat = p_seat and match_no = st.match_no;
  out := jsonb_build_object(
    'v', r.version,
    'room', jsonb_build_object('id', r.id, 'code', r.code, 'status', r.status),
    'me', p_seat,
    'players', (select coalesce(jsonb_agg(jsonb_build_object(
                  'seat', seat, 'name', name, 'ready', ready, 'setup_done', setup_done,
                  'seen_secs', extract(epoch from now() - last_seen)::int, 'left', left_at is not null) order by seat), '[]')
                from public.room_players where room_id = p_room),
    'game', jsonb_build_object(
      'match_no', st.match_no, 'phase', st.phase, 'board', st.board_order, 'first_seat', st.first_seat,
      'current_seat', st.current_seat, 'turn_no', st.turn_no, 'round', st.turn_no / 2 + 1,
      'winner_seat', st.winner_seat, 'result', case when st.phase = 'finished' then st.result end,
      'pending', (select jsonb_build_object('id', id, 'asker_seat', asker_seat, 'question', question, 'round', round)
                    from public.game_questions where id = st.pending_question),
      'started_at', st.started_at, 'ended_at', st.ended_at),
    'mine', case when mine.room_id is not null and st.phase in ('setup','playing','finished')
                 then jsonb_build_object('eliminated', to_jsonb(mine.eliminated), 'seq', mine.elim_seq) end,
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'round', round, 'asker_seat', asker_seat,
                    'question', question, 'answer', answer) order by id), '[]')
                  from public.game_questions where room_id = p_room and match_no = st.match_no and answer is not null),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('match_no', match_no, 'winner_seat', winner_seat,
                    'winner_name', winner_name, 'loser_name', loser_name, 'rounds', rounds, 'questions', questions,
                    'winner_questions', winner_questions, 'ending', ending, 'duration_secs', duration_secs,
                    'ended_at', ended_at) order by match_no desc), '[]')
                from (select * from public.game_history where room_id = p_room order by match_no desc limit 50) h)
  );
  return out;
end $$;

revoke all on all functions in schema gw_private from public, anon;
grant execute on function gw_private.is_member(uuid), gw_private.is_member_topic(text) to authenticated;

-- =====================================================================
-- Public API: the only operations browsers can perform.
-- =====================================================================

create or replace function public.gw_create_room(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := gw_private.uid(); n text := gw_private.clean_name(p_name);
        words text[] := array['PIXEL','NEON','ARCADE','TURBO','RETRO','COMBO','BONUS','LASER','GHOST','COIN','JOY','BLAST','COMET','NOVA','ROCKET','PRISM'];
        alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text; rid uuid; i int;
begin
  if (select count(*) from public.game_rooms where created_by = u and created_at > now() - interval '1 hour') >= 20 then
    perform gw_private.fail('TOO_MANY_ROOMS');
  end if;
  for attempt in 1..20 loop
    c := words[1 + floor(random() * array_length(words,1))::int] || '-';
    for i in 1..4 loop c := c || substr(alphabet, 1 + (get_byte(uuid_send(gen_random_uuid()), i) % 32), 1); end loop;
    begin
      insert into public.game_rooms (code, created_by) values (c, u) returning id into rid;
      exit;
    exception when unique_violation then rid := null;
    end;
  end loop;
  if rid is null then perform gw_private.fail('TRY_AGAIN'); end if;
  insert into public.room_players (room_id, seat, user_id, name) values (rid, 1, u, n);
  insert into public.game_public_state (room_id) values (rid);
  return jsonb_build_object('room_id', rid, 'code', c);
end $$;

create or replace function public.gw_join_room(p_code text, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := gw_private.uid(); n text; r public.game_rooms; s smallint; other text;
begin
  select * into r from public.game_rooms where code = upper(btrim(coalesce(p_code,''))) for update;
  if r.id is null then perform gw_private.fail('ROOM_NOT_FOUND'); end if;
  select seat into s from public.room_players where room_id = r.id and user_id = u and left_at is null;
  if s is not null then return jsonb_build_object('room_id', r.id, 'code', r.code, 'seat', s); end if;  -- already in: rejoin
  if r.status = 'closed' then perform gw_private.fail('ROOM_CLOSED'); end if;
  if exists (select 1 from public.room_players where room_id = r.id and seat = 2) then perform gw_private.fail('ROOM_FULL'); end if;
  if r.created_at < now() - interval '24 hours' then perform gw_private.fail('ROOM_EXPIRED'); end if;
  n := gw_private.clean_name(p_name);
  select name into other from public.room_players where room_id = r.id and seat = 1;
  if n = other then n := left(n, 10) || ' 2'; end if;
  insert into public.room_players (room_id, seat, user_id, name) values (r.id, 2, u, n);
  update public.game_rooms set status = 'active' where id = r.id;
  perform gw_private.touch(r.id);
  return jsonb_build_object('room_id', r.id, 'code', r.code, 'seat', 2);
end $$;

-- Room by code. Members get their full view; anyone else gets only what the
-- join screen needs (whether a seat is free and who is waiting).
create or replace function public.gw_get_state(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := gw_private.uid(); r public.game_rooms; s smallint;
begin
  select * into r from public.game_rooms where code = upper(btrim(coalesce(p_code,'')));
  if r.id is null then perform gw_private.fail('ROOM_NOT_FOUND'); end if;
  select seat into s from public.room_players where room_id = r.id and user_id = u and left_at is null;
  if s is null then
    return jsonb_build_object('member', false, 'room', jsonb_build_object('code', r.code, 'status', r.status,
      'open', r.status = 'waiting' and r.created_at > now() - interval '24 hours'
              and not exists (select 1 from public.room_players where room_id = r.id and seat = 2),
      'host', (select name from public.room_players where room_id = r.id and seat = 1)));
  end if;
  update public.room_players set last_seen = now() where room_id = r.id and seat = s;
  return gw_private.state_for(r.id, s) || jsonb_build_object('member', true);
end $$;

-- Heartbeat + poll. Returns the full view only when the version changed.
create or replace function public.gw_sync(p_room uuid, p_version bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s smallint := gw_private.my_seat(p_room, false); v bigint; opp record;
begin
  update public.room_players set last_seen = now() where room_id = p_room and seat = s;
  select version into v from public.game_rooms where id = p_room;
  select extract(epoch from now() - last_seen)::int as secs, left_at is not null as gone into opp
    from public.room_players where room_id = p_room and seat = 3 - s;
  if v is distinct from p_version then
    return gw_private.state_for(p_room, s) || jsonb_build_object('member', true);
  end if;
  return jsonb_build_object('v', v, 'opp_seen_secs', opp.secs, 'opp_left', opp.gone);
end $$;

create or replace function public.gw_set_ready(p_room uuid, p_ready boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s smallint := gw_private.my_seat(p_room); st public.game_public_state; r public.game_rooms;
begin
  select * into r from public.game_rooms where id = p_room;
  select * into st from public.game_public_state where room_id = p_room;
  if r.status <> 'active' then perform gw_private.fail('WAITING_FOR_OPPONENT'); end if;
  if st.phase not in ('lobby','finished') then perform gw_private.fail('MATCH_IN_PROGRESS'); end if;
  update public.room_players set ready = coalesce(p_ready, false) where room_id = p_room and seat = s;
  if (select count(*) from public.room_players where room_id = p_room and ready and left_at is null) = 2 then
    perform gw_private.start_match(p_room);
  end if;
  perform gw_private.touch(p_room);
  return jsonb_build_object('ok', true);
end $$;

-- Returns ONLY the caller's own secret character id.
create or replace function public.gw_reveal_secret(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s smallint := gw_private.my_seat(p_room, false); st public.game_public_state; sec text;
begin
  select * into st from public.game_public_state where room_id = p_room;
  if st.phase not in ('setup','playing') then perform gw_private.fail('NO_ACTIVE_MATCH'); end if;
  select secret into sec from public.player_private_state
   where room_id = p_room and seat = s and user_id = gw_private.uid() and match_no = st.match_no;
  return jsonb_build_object('secret', sec);
end $$;

create or replace function public.gw_finish_setup(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s smallint := gw_private.my_seat(p_room); st public.game_public_state; f smallint;
begin
  select * into st from public.game_public_state where room_id = p_room;
  if st.phase <> 'setup' then return jsonb_build_object('ok', true); end if;   -- already started: harmless repeat
  update public.room_players set setup_done = true where room_id = p_room and seat = s;
  if (select count(*) from public.room_players where room_id = p_room and setup_done) = 2 then
    f := 1 + (get_byte(uuid_send(gen_random_uuid()), 0) % 2);
    update public.game_public_state set phase = 'playing', first_seat = f, current_seat = f, turn_no = 0, started_at = now()
     where room_id = p_room;
  end if;
  perform gw_private.touch(p_room);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.gw_ask(p_room uuid, p_question text, p_client_key uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s smallint := gw_private.my_seat(p_room); st public.game_public_state; q text; qid bigint;
begin
  select id into qid from public.game_questions where room_id = p_room and client_key = p_client_key;
  if qid is not null then return jsonb_build_object('ok', true, 'id', qid); end if;   -- retry of the same request
  select * into st from public.game_public_state where room_id = p_room;
  if st.phase <> 'playing' then perform gw_private.fail('NO_ACTIVE_MATCH'); end if;
  if st.current_seat <> s then perform gw_private.fail('NOT_YOUR_TURN'); end if;
  if st.pending_question is not null then perform gw_private.fail('QUESTION_PENDING'); end if;
  q := btrim(regexp_replace(coalesce(p_question,''), '[[:cntrl:]]', ' ', 'g'));
  if char_length(q) < 1 or char_length(q) > 120 then perform gw_private.fail('BAD_QUESTION'); end if;
  insert into public.game_questions (room_id, match_no, round, asker_seat, question, client_key)
    values (p_room, st.match_no, st.turn_no / 2 + 1, s, q, p_client_key) returning id into qid;
  update public.game_public_state set pending_question = qid where room_id = p_room;
  perform gw_private.touch(p_room);
  return jsonb_build_object('ok', true, 'id', qid);
end $$;

-- Only the player who was asked may answer. The turn then passes to them.
create or replace function public.gw_answer(p_room uuid, p_question bigint, p_answer boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s smallint := gw_private.my_seat(p_room); st public.game_public_state; q public.game_questions;
begin
  select * into q from public.game_questions where id = p_question and room_id = p_room;
  if q.id is null then perform gw_private.fail('NO_SUCH_QUESTION'); end if;
  if q.answer is not null then return jsonb_build_object('ok', true); end if;   -- already answered: harmless repeat
  if p_answer is null then perform gw_private.fail('BAD_ANSWER'); end if;
  select * into st from public.game_public_state where room_id = p_room;
  if st.phase <> 'playing' or st.pending_question is distinct from q.id then perform gw_private.fail('NO_SUCH_QUESTION'); end if;
  if q.asker_seat = s then perform gw_private.fail('CANNOT_ANSWER_OWN_QUESTION'); end if;
  update public.game_questions set answer = p_answer, answered_at = now() where id = q.id;
  update public.game_public_state set pending_question = null, turn_no = turn_no + 1, current_seat = s where room_id = p_room;
  perform gw_private.touch(p_room);
  return jsonb_build_object('ok', true);
end $$;

-- Saves the caller's own eliminations. p_seq orders requests so a delayed
-- older request can never overwrite a newer one. No broadcast: the opponent
-- is not even told that something changed.
create or replace function public.gw_set_eliminated(p_room uuid, p_ids text[], p_seq bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s smallint := gw_private.my_seat(p_room, false); st public.game_public_state; mine public.player_private_state; clean text[];
begin
  select * into st from public.game_public_state where room_id = p_room;
  if st.phase <> 'playing' then perform gw_private.fail('NO_ACTIVE_MATCH'); end if;
  select * into mine from public.player_private_state
   where room_id = p_room and seat = s and match_no = st.match_no for update;
  if mine.room_id is null then perform gw_private.fail('NO_ACTIVE_MATCH'); end if;
  if exists (select 1 from unnest(coalesce(p_ids,'{}')) x where x not in (select id from gw_private.characters())) then
    perform gw_private.fail('UNKNOWN_CHARACTER');
  end if;
  if p_seq is null or p_seq <= mine.elim_seq then
    return jsonb_build_object('eliminated', to_jsonb(mine.eliminated), 'seq', mine.elim_seq, 'stale', true);
  end if;
  select coalesce(array_agg(distinct x order by x), '{}') into clean from unnest(coalesce(p_ids,'{}')) x;
  update public.player_private_state set eliminated = clean, elim_seq = p_seq, updated_at = now()
   where room_id = p_room and seat = s;
  return jsonb_build_object('eliminated', to_jsonb(clean), 'seq', p_seq);
end $$;

-- Checked on the server against the opponent's secret. Ends the match either way.
create or replace function public.gw_guess(p_room uuid, p_character text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s smallint := gw_private.my_seat(p_room); st public.game_public_state; target text;
begin
  select * into st from public.game_public_state where room_id = p_room;
  if st.phase = 'finished' then return jsonb_build_object('ok', true); end if;   -- double click after the end
  if st.phase <> 'playing' then perform gw_private.fail('NO_ACTIVE_MATCH'); end if;
  if st.current_seat <> s then perform gw_private.fail('NOT_YOUR_TURN'); end if;
  if st.pending_question is not null then perform gw_private.fail('QUESTION_PENDING'); end if;
  if p_character is null or p_character not in (select id from gw_private.characters()) then perform gw_private.fail('UNKNOWN_CHARACTER'); end if;
  select secret into target from public.player_private_state where room_id = p_room and seat = 3 - s and match_no = st.match_no;
  if target = p_character then
    perform gw_private.finish(p_room, s, 'correct_guess', p_character);
  else
    perform gw_private.finish(p_room, (3 - s)::smallint, 'wrong_guess', p_character);
  end if;
  perform gw_private.touch(p_room);
  return jsonb_build_object('ok', true);
end $$;

-- Leaving during a match counts as a loss. The room then closes.
create or replace function public.gw_leave_room(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s smallint := gw_private.my_seat(p_room); st public.game_public_state;
begin
  select * into st from public.game_public_state where room_id = p_room;
  if st.phase in ('setup','playing') and exists (select 1 from public.room_players where room_id = p_room and seat = 3 - s) then
    perform gw_private.finish(p_room, (3 - s)::smallint, 'left', null);
  end if;
  update public.room_players set left_at = now(), ready = false where room_id = p_room and seat = s;
  update public.game_rooms set status = 'closed' where id = p_room;
  perform gw_private.touch(p_room);
  return jsonb_build_object('ok', true);
end $$;

-- After 5 minutes without any sign of the opponent, the remaining player may take the win.
create or replace function public.gw_claim_win(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s smallint := gw_private.my_seat(p_room); st public.game_public_state; seen timestamptz;
begin
  select * into st from public.game_public_state where room_id = p_room;
  if st.phase not in ('setup','playing') then perform gw_private.fail('NO_ACTIVE_MATCH'); end if;
  select last_seen into seen from public.room_players where room_id = p_room and seat = 3 - s;
  if seen > now() - interval '5 minutes' then perform gw_private.fail('OPPONENT_STILL_CONNECTED'); end if;
  perform gw_private.finish(p_room, s, 'timeout', null);
  perform gw_private.touch(p_room);
  return jsonb_build_object('ok', true);
end $$;

-- Only signed-in players (including anonymous guests) may call the API.
revoke all on function public.gw_create_room(text), public.gw_join_room(text, text), public.gw_get_state(text),
  public.gw_sync(uuid, bigint), public.gw_set_ready(uuid, boolean), public.gw_reveal_secret(uuid),
  public.gw_finish_setup(uuid), public.gw_ask(uuid, text, uuid), public.gw_answer(uuid, bigint, boolean),
  public.gw_set_eliminated(uuid, text[], bigint), public.gw_guess(uuid, text), public.gw_leave_room(uuid),
  public.gw_claim_win(uuid)
  from public, anon;
grant execute on function public.gw_create_room(text), public.gw_join_room(text, text), public.gw_get_state(text),
  public.gw_sync(uuid, bigint), public.gw_set_ready(uuid, boolean), public.gw_reveal_secret(uuid),
  public.gw_finish_setup(uuid), public.gw_ask(uuid, text, uuid), public.gw_answer(uuid, bigint, boolean),
  public.gw_set_eliminated(uuid, text[], bigint), public.gw_guess(uuid, text), public.gw_leave_room(uuid),
  public.gw_claim_win(uuid)
  to authenticated;
