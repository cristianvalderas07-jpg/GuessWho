-- =====================================================================
-- GUESS WHO? ARCADE ONLINE: character editor and roster management
-- =====================================================================
-- Run AFTER 20261227000000_guess_who_online.sql. Safe to run again.
-- Nothing existing is dropped except the old hard-coded character list
-- function, which this file replaces with the game_characters table.
--
--   * game_characters is the roster. Every browser reads it; only editors
--     can change it, and only through the gw_* functions below.
--   * Each match copies the active roster when it starts (game_public_state.roster),
--     so editing never changes a match in progress, its secrets or its history.
--   * Characters are never deleted, only deactivated. IDs never change.
--   * Editors: run   select gw_private.new_editor_code();   in the SQL Editor,
--     then type that code in the game's CHARACTER EDITOR. Only people with
--     access to your Supabase dashboard can create a code.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Roster
-- ---------------------------------------------------------------------
create table if not exists public.game_characters (
  id           text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(id) <= 48),
  name         text not null check (char_length(name) between 1 and 40),
  full_name    text not null default '' check (char_length(full_name) <= 80),
  profession   text not null check (char_length(profession) between 1 and 30),
  secondary    text not null default '' check (char_length(secondary) <= 40),
  category     text not null check (category in ('Sports','Music','Film & TV','Politics','Internet','Royalty','Business','Other')),
  gender       text not null check (gender in ('m','f','x')),
  nationality  text not null default '' check (char_length(nationality) <= 40),
  country      text not null default '' check (char_length(country) <= 40),
  region       text not null default '' check (region in ('','Europe','North America','Latin America','Caribbean','Africa','Asia','Middle East','Oceania')),
  language     text not null default '' check (char_length(language) <= 60),
  born         date,
  died         date,
  approx_age   smallint check (approx_age between 0 and 130),
  age_note     text not null default '' check (char_length(age_note) <= 20),
  known_for    text not null default '' check (char_length(known_for) <= 120),
  description  text not null default '' check (char_length(description) <= 160),
  stage_name   boolean not null default false,
  led_country  boolean not null default false,
  athlete      boolean not null default false,
  hair_color   text not null default 'unknown' check (hair_color in ('unknown','dark','blonde','red','grey','other')),
  hair_length  text not null default 'unknown' check (hair_length in ('unknown','short','long')),
  facial_hair  text not null default 'unknown' check (facial_hair in ('unknown','yes','no')),
  traits       text[] not null default '{}' check (cardinality(traits) <= 12),
  photo_path   text check (photo_path ~ '^[a-z0-9]+(-[a-z0-9]+)*/[0-9]{10,16}\.jpg$'),
  active       boolean not null default true,
  sort         int not null default 1000,
  defaults     jsonb,          -- original values, for RESET TO DEFAULT
  version      int not null default 1,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  updated_by_name text,
  constraint game_characters_dates_check check (died is null or born is null or died >= born)
);
create index if not exists game_characters_active_idx on public.game_characters (active, sort);

create table if not exists public.game_character_changes (
  id               bigint generated always as identity primary key,
  character_id     text not null,
  character_name   text not null,
  field            text not null,
  old_value        text,
  new_value        text,
  changed_by       uuid,
  changed_by_name  text,
  changed_at       timestamptz not null default now()
);
create index if not exists game_character_changes_idx on public.game_character_changes (character_id, changed_at desc);

create table if not exists gw_private.editors (
  user_id   uuid primary key,
  ref       uuid not null default gen_random_uuid() unique,   -- shown to owners instead of the user id
  name      text not null,
  role      text not null check (role in ('owner','editor')),
  added_by  uuid,
  added_at  timestamptz not null default now()
);
create table if not exists gw_private.settings (key text primary key, value text not null);
create table if not exists gw_private.claim_attempts (user_id uuid not null, at timestamptz not null default now());
create table if not exists gw_private.roster_meta (id int primary key default 1 check (id = 1), version bigint not null default 1);
insert into gw_private.roster_meta (id) values (1) on conflict do nothing;

alter table public.game_public_state add column if not exists roster jsonb;     -- frozen copy for this match
alter table public.game_history      add column if not exists secret_names jsonb;

-- Everyone signed in may read the roster. Nobody may write it directly.
alter table public.game_characters        enable row level security;
alter table public.game_character_changes enable row level security;
revoke all on public.game_characters, public.game_character_changes from public, anon, authenticated;
grant select on public.game_characters to authenticated;
drop policy if exists "signed in players read roster" on public.game_characters;
create policy "signed in players read roster" on public.game_characters for select to authenticated using (true);

-- ---------------------------------------------------------------------
-- Editors
-- ---------------------------------------------------------------------
create or replace function gw_private.is_editor() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from gw_private.editors where user_id = (select auth.uid()))
$$;

-- Run this yourself in the SQL Editor. It prints a new code and makes any old one stop working.
create or replace function gw_private.new_editor_code() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea := uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid());
        code text := ''; salt text := encode(uuid_send(gen_random_uuid()), 'hex'); i int;
begin
  for i in 0..14 loop
    if i in (5, 10) then code := code || '-'; end if;
    code := code || substr(alphabet, 1 + (get_byte(b, i) % 32), 1);
  end loop;
  insert into gw_private.settings values ('editor_code_salt', salt) on conflict (key) do update set value = excluded.value;
  insert into gw_private.settings values ('editor_code_hash', encode(sha256(convert_to(salt || code, 'UTF8')), 'hex'))
    on conflict (key) do update set value = excluded.value;
  return code;
end $$;

create or replace function gw_private.editor_name() returns text
language sql stable security definer set search_path = '' as $$
  select name from gw_private.editors where user_id = (select auth.uid())
$$;

-- ---------------------------------------------------------------------
-- Shuffle for any roster size: no 3 of a gender in a row and every column
-- mixed when possible, relaxing the rules for unusual rosters.
-- ---------------------------------------------------------------------
create or replace function gw_private.board_order(p_ids text[], p_g text[]) returns text[]
language plpgsql volatile set search_path = '' as $$
declare o text[]; g text[]; n int := coalesce(array_length(p_ids, 1), 0); ok boolean; tries int := 0; c int;
begin
  loop
    tries := tries + 1;
    select array_agg(id order by r), array_agg(gd order by r) into o, g
      from (select p_ids[i] as id, p_g[i] as gd, gen_random_uuid() as r from generate_series(1, n) i) s;
    ok := true;
    if tries <= 6000 then
      for i in 3..n loop
        if g[i] = g[i-1] and g[i] = g[i-2] then ok := false; exit; end if;
      end loop;
    end if;
    if ok and tries <= 3000 and n >= 12 then
      for c in 1..6 loop
        if (select count(distinct g[k]) from generate_series(c, n, 6) k) < 2 then ok := false; exit; end if;
      end loop;
    end if;
    if ok then return o; end if;
  end loop;
end $$;

create or replace function gw_private.char_public(c public.game_characters) returns jsonb
language sql stable set search_path = '' as $$
  select to_jsonb(c) - 'defaults' - 'created_at' - 'sort' || jsonb_build_object('has_default', c.defaults is not null)
$$;

create or replace function gw_private.roster_changed() returns void
language plpgsql security definer set search_path = '' as $$
declare v bigint;
begin
  update gw_private.roster_meta set version = version + 1 where id = 1 returning version into v;
  begin
    perform realtime.send(jsonb_build_object('v', v), 'roster', 'gw-roster', true);
  exception when others then null;
  end;
end $$;

-- Validates and stores one character, recording every changed field.
create or replace function gw_private.store_character(p_old public.game_characters, p_new public.game_characters, p_creating boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare n public.game_characters := p_new; who text := gw_private.editor_name(); oj jsonb; nj jsonb; k text; cn text;
        fields text[] := array['name','full_name','profession','secondary','category','gender','nationality','country','region',
          'language','born','died','approx_age','age_note','known_for','description','stage_name','led_country','athlete',
          'hair_color','hair_length','facial_hair','traits','photo_path','active'];
begin
  -- tidy text
  n.name := btrim(coalesce(n.name,'')); n.full_name := btrim(coalesce(n.full_name,'')); n.profession := btrim(coalesce(n.profession,''));
  n.secondary := btrim(coalesce(n.secondary,'')); n.nationality := btrim(coalesce(n.nationality,'')); n.country := btrim(coalesce(n.country,''));
  n.language := btrim(coalesce(n.language,'')); n.age_note := btrim(coalesce(n.age_note,'')); n.known_for := btrim(coalesce(n.known_for,''));
  n.description := btrim(coalesce(n.description,'')); n.region := coalesce(n.region,'');
  select coalesce(array_agg(t), '{}') into n.traits from (select left(btrim(x), 30) as t from unnest(coalesce(n.traits,'{}')) x where btrim(x) <> '' limit 12) s;
  if n.born > current_date or n.died > current_date then perform gw_private.fail('BAD_FIELD:born'); end if;
  if n.photo_path is distinct from p_old.photo_path and n.photo_path is not null then
    if n.photo_path !~ ('^' || n.id || '/[0-9]{10,16}\.jpg$')
       or not exists (select 1 from storage.objects where bucket_id = 'gw-photos' and name = n.photo_path) then
      perform gw_private.fail('BAD_PHOTO');
    end if;
  end if;
  n.version := coalesce(p_old.version, 0) + 1; n.updated_at := now(); n.updated_by_name := who;
  begin
    if p_creating then
      n.created_at := now(); n.defaults := null; n.sort := coalesce((select max(sort) + 1 from public.game_characters), 0);
      insert into public.game_characters values (n.*);
    else
      update public.game_characters set
        name = n.name, full_name = n.full_name, profession = n.profession, secondary = n.secondary, category = n.category,
        gender = n.gender, nationality = n.nationality, country = n.country, region = n.region, language = n.language,
        born = n.born, died = n.died, approx_age = n.approx_age, age_note = n.age_note, known_for = n.known_for,
        description = n.description, stage_name = n.stage_name, led_country = n.led_country, athlete = n.athlete,
        hair_color = n.hair_color, hair_length = n.hair_length, facial_hair = n.facial_hair, traits = n.traits,
        photo_path = n.photo_path, active = n.active, version = n.version, updated_at = n.updated_at, updated_by_name = n.updated_by_name
      where id = n.id;
    end if;
  exception
    when check_violation or not_null_violation then
      get stacked diagnostics cn = constraint_name;
      if cn is null or cn = '' then get stacked diagnostics cn = column_name; end if;
      perform gw_private.fail('BAD_FIELD:' || regexp_replace(coalesce(cn,'field'), '^game_characters_(.*)_check$', '\1'));
    when unique_violation then perform gw_private.fail('ID_TAKEN');
  end;
  oj := case when p_creating then '{}'::jsonb else to_jsonb(p_old) end; nj := to_jsonb(n);
  if p_creating then
    insert into public.game_character_changes (character_id, character_name, field, old_value, new_value, changed_by, changed_by_name)
      values (n.id, n.name, 'created', null, n.name, auth.uid(), who);
  else
    foreach k in array fields loop
      if oj -> k is distinct from nj -> k then
        insert into public.game_character_changes (character_id, character_name, field, old_value, new_value, changed_by, changed_by_name)
          values (n.id, n.name, k, oj ->> k, nj ->> k, auth.uid(), who);
      end if;
    end loop;
  end if;
  perform gw_private.roster_changed();
  return gw_private.char_public(n);
end $$;

-- ---------------------------------------------------------------------
-- Matches now use the database roster, frozen per match
-- ---------------------------------------------------------------------
create or replace function gw_private.start_match(p_room uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare prev text[]; picks text[]; m int; snap jsonb; ids text[]; gs text[];
begin
  select coalesce(array_agg(secret), '{}') into prev from public.player_private_state where room_id = p_room;
  select jsonb_agg(gw_private.char_public(c) order by c.sort, c.id), array_agg(c.id order by c.sort, c.id), array_agg(c.gender order by c.sort, c.id)
    into snap, ids, gs from public.game_characters c where c.active;
  if coalesce(array_length(ids, 1), 0) < 2 then perform gw_private.fail('ROSTER_TOO_SMALL'); end if;
  -- two different secrets, avoiding last match's pair when the roster allows it
  select array_agg(id) into picks from (select x as id from unnest(ids) x order by (x = any(prev)), gen_random_uuid() limit 2) s;
  update public.game_public_state
     set match_no = match_no + 1, phase = 'setup', board_order = gw_private.board_order(ids, gs), roster = snap,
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

-- ---------------------------------------------------------------------
-- The original 30 characters, same IDs as before (generated from assets/roster-default.js).
-- Existing rows are never overwritten.
-- ---------------------------------------------------------------------
insert into public.game_characters (id, name, full_name, profession, secondary, category, gender, nationality, country, region, language, born, died, approx_age, age_note, known_for, description, stage_name, led_country, athlete, hair_color, hair_length, facial_hair, traits, sort, defaults) values
  ('lamine-yamal', 'Lamine Yamal', 'Lamine Yamal Nasraoui Ebana', 'Footballer', '', 'Sports', 'm', 'Spanish', 'Spain', 'Europe', 'Spanish', '2007-07-13', null, null, '', 'FC Barcelona, Spain', 'Winger for Barcelona and Spain', false, false, true, 'unknown', 'unknown', 'unknown', '{}'::text[], 0, '{"name": "Lamine Yamal", "full_name": "Lamine Yamal Nasraoui Ebana", "profession": "Footballer", "secondary": "", "category": "Sports", "gender": "m", "nationality": "Spanish", "country": "Spain", "region": "Europe", "language": "Spanish", "born": "2007-07-13", "died": null, "approx_age": null, "age_note": "", "known_for": "FC Barcelona, Spain", "description": "Winger for Barcelona and Spain", "stage_name": false, "led_country": false, "athlete": true, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('lionel-messi', 'Lionel Messi', 'Lionel Andrés Messi', 'Footballer', '', 'Sports', 'm', 'Argentine', 'Argentina', 'Latin America', 'Spanish', '1987-06-24', null, null, '', 'Football, Argentina', '2022 World Cup winner with Argentina', false, false, true, 'unknown', 'unknown', 'unknown', '{}'::text[], 1, '{"name": "Lionel Messi", "full_name": "Lionel Andrés Messi", "profession": "Footballer", "secondary": "", "category": "Sports", "gender": "m", "nationality": "Argentine", "country": "Argentina", "region": "Latin America", "language": "Spanish", "born": "1987-06-24", "died": null, "approx_age": null, "age_note": "", "known_for": "Football, Argentina", "description": "2022 World Cup winner with Argentina", "stage_name": false, "led_country": false, "athlete": true, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('bad-bunny', 'Bad Bunny', 'Benito Antonio Martínez Ocasio', 'Singer', 'Rapper', 'Music', 'm', 'Puerto Rican', 'Puerto Rico', 'Latin America', 'Spanish', '1994-03-10', null, null, '', 'Reggaeton, Latin trap', 'Singer and rapper', true, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 2, '{"name": "Bad Bunny", "full_name": "Benito Antonio Martínez Ocasio", "profession": "Singer", "secondary": "Rapper", "category": "Music", "gender": "m", "nationality": "Puerto Rican", "country": "Puerto Rico", "region": "Latin America", "language": "Spanish", "born": "1994-03-10", "died": null, "approx_age": null, "age_note": "", "known_for": "Reggaeton, Latin trap", "description": "Singer and rapper", "stage_name": true, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('rauw-alejandro', 'Rauw Alejandro', 'Raúl Alejandro Ocasio Ruiz', 'Singer', '', 'Music', 'm', 'Puerto Rican', 'Puerto Rico', 'Latin America', 'Spanish', '1993-01-10', null, null, '', 'Reggaeton, Latin pop', 'Singer', true, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 3, '{"name": "Rauw Alejandro", "full_name": "Raúl Alejandro Ocasio Ruiz", "profession": "Singer", "secondary": "", "category": "Music", "gender": "m", "nationality": "Puerto Rican", "country": "Puerto Rico", "region": "Latin America", "language": "Spanish", "born": "1993-01-10", "died": null, "approx_age": null, "age_note": "", "known_for": "Reggaeton, Latin pop", "description": "Singer", "stage_name": true, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('donald-trump', 'Donald Trump', 'Donald John Trump', 'Politician', 'Businessman', 'Politics', 'm', 'American', 'USA', 'North America', 'English', '1946-06-14', null, null, '', 'US presidency', 'Elected US president in 2016 and 2024', false, true, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 4, '{"name": "Donald Trump", "full_name": "Donald John Trump", "profession": "Politician", "secondary": "Businessman", "category": "Politics", "gender": "m", "nationality": "American", "country": "USA", "region": "North America", "language": "English", "born": "1946-06-14", "died": null, "approx_age": null, "age_note": "", "known_for": "US presidency", "description": "Elected US president in 2016 and 2024", "stage_name": false, "led_country": true, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('hamzah-el-emad', 'Hamzah El-Emad', 'Hamzah El-Emad', 'YouTuber', 'Slushy Noobz', 'Internet', 'm', 'Canadian', 'Canada', 'North America', 'English', null, null, 25, '20s', 'Slushy Noobz', 'One half of Slushy Noobz', false, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 5, '{"name": "Hamzah El-Emad", "full_name": "Hamzah El-Emad", "profession": "YouTuber", "secondary": "Slushy Noobz", "category": "Internet", "gender": "m", "nationality": "Canadian", "country": "Canada", "region": "North America", "language": "English", "born": null, "died": null, "approx_age": 25, "age_note": "20s", "known_for": "Slushy Noobz", "description": "One half of Slushy Noobz", "stage_name": false, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('martin-andrijasevic', 'Martin Andrijasevic', 'Martin Andrijasevic', 'YouTuber', 'Slushy Noobz', 'Internet', 'm', 'Canadian', 'Canada', 'North America', 'English', null, null, 25, '20s', 'Slushy Noobz', 'One half of Slushy Noobz', false, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 6, '{"name": "Martin Andrijasevic", "full_name": "Martin Andrijasevic", "profession": "YouTuber", "secondary": "Slushy Noobz", "category": "Internet", "gender": "m", "nationality": "Canadian", "country": "Canada", "region": "North America", "language": "English", "born": null, "died": null, "approx_age": 25, "age_note": "20s", "known_for": "Slushy Noobz", "description": "One half of Slushy Noobz", "stage_name": false, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('pedro-sanchez', 'Pedro Sánchez', 'Pedro Sánchez Pérez-Castejón', 'Politician', '', 'Politics', 'm', 'Spanish', 'Spain', 'Europe', 'Spanish', '1972-02-29', null, null, '', 'Spanish government', 'Became prime minister of Spain in 2018', false, true, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 7, '{"name": "Pedro Sánchez", "full_name": "Pedro Sánchez Pérez-Castejón", "profession": "Politician", "secondary": "", "category": "Politics", "gender": "m", "nationality": "Spanish", "country": "Spain", "region": "Europe", "language": "Spanish", "born": "1972-02-29", "died": null, "approx_age": null, "age_note": "", "known_for": "Spanish government", "description": "Became prime minister of Spain in 2018", "stage_name": false, "led_country": true, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('kylian-mbappe', 'Kylian Mbappé', 'Kylian Mbappé Lottin', 'Footballer', '', 'Sports', 'm', 'French', 'France', 'Europe', 'French', '1998-12-20', null, null, '', 'Football, France', '2018 World Cup winner with France', false, false, true, 'unknown', 'unknown', 'unknown', '{}'::text[], 8, '{"name": "Kylian Mbappé", "full_name": "Kylian Mbappé Lottin", "profession": "Footballer", "secondary": "", "category": "Sports", "gender": "m", "nationality": "French", "country": "France", "region": "Europe", "language": "French", "born": "1998-12-20", "died": null, "approx_age": null, "age_note": "", "known_for": "Football, France", "description": "2018 World Cup winner with France", "stage_name": false, "led_country": false, "athlete": true, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('rosalia', 'Rosalía', 'Rosalía Vila Tobella', 'Singer', 'Songwriter', 'Music', 'f', 'Spanish', 'Spain', 'Europe', 'Spanish', '1992-09-25', null, null, '', 'Flamenco pop', 'Singer and songwriter', false, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 9, '{"name": "Rosalía", "full_name": "Rosalía Vila Tobella", "profession": "Singer", "secondary": "Songwriter", "category": "Music", "gender": "f", "nationality": "Spanish", "country": "Spain", "region": "Europe", "language": "Spanish", "born": "1992-09-25", "died": null, "approx_age": null, "age_note": "", "known_for": "Flamenco pop", "description": "Singer and songwriter", "stage_name": false, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('olivia-rodrigo', 'Olivia Rodrigo', 'Olivia Isabel Rodrigo', 'Singer', 'Songwriter', 'Music', 'f', 'American', 'USA', 'North America', 'English', '2003-02-20', null, null, '', 'Pop rock', 'Singer and songwriter', false, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 10, '{"name": "Olivia Rodrigo", "full_name": "Olivia Isabel Rodrigo", "profession": "Singer", "secondary": "Songwriter", "category": "Music", "gender": "f", "nationality": "American", "country": "USA", "region": "North America", "language": "English", "born": "2003-02-20", "died": null, "approx_age": null, "age_note": "", "known_for": "Pop rock", "description": "Singer and songwriter", "stage_name": false, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('sydney-sweeney', 'Sydney Sweeney', 'Sydney Bernice Sweeney', 'Actress', '', 'Film & TV', 'f', 'American', 'USA', 'North America', 'English', '1997-09-12', null, null, '', 'Euphoria', 'Actress, known for Euphoria', false, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 11, '{"name": "Sydney Sweeney", "full_name": "Sydney Bernice Sweeney", "profession": "Actress", "secondary": "", "category": "Film & TV", "gender": "f", "nationality": "American", "country": "USA", "region": "North America", "language": "English", "born": "1997-09-12", "died": null, "approx_age": null, "age_note": "", "known_for": "Euphoria", "description": "Actress, known for Euphoria", "stage_name": false, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('taylor-swift', 'Taylor Swift', 'Taylor Alison Swift', 'Singer', 'Songwriter', 'Music', 'f', 'American', 'USA', 'North America', 'English', '1989-12-13', null, null, '', 'Pop music, songwriting', 'Singer and songwriter', false, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 12, '{"name": "Taylor Swift", "full_name": "Taylor Alison Swift", "profession": "Singer", "secondary": "Songwriter", "category": "Music", "gender": "f", "nationality": "American", "country": "USA", "region": "North America", "language": "English", "born": "1989-12-13", "died": null, "approx_age": null, "age_note": "", "known_for": "Pop music, songwriting", "description": "Singer and songwriter", "stage_name": false, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('stevie-nicks', 'Stevie Nicks', 'Stephanie Lynn Nicks', 'Singer', 'Songwriter', 'Music', 'f', 'American', 'USA', 'North America', 'English', '1948-05-26', null, null, '', 'Fleetwood Mac', 'Singer, solo and with Fleetwood Mac', false, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 13, '{"name": "Stevie Nicks", "full_name": "Stephanie Lynn Nicks", "profession": "Singer", "secondary": "Songwriter", "category": "Music", "gender": "f", "nationality": "American", "country": "USA", "region": "North America", "language": "English", "born": "1948-05-26", "died": null, "approx_age": null, "age_note": "", "known_for": "Fleetwood Mac", "description": "Singer, solo and with Fleetwood Mac", "stage_name": false, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('isabella-i-of-castile', 'Isabella I of Castile', 'Isabel I de Castilla, "la Católica"', 'Queen', '', 'Royalty', 'f', 'Castilian', 'Spain', 'Europe', 'Spanish', '1451-04-22', '1504-11-26', null, '', 'Catholic Monarchs', 'Queen of Castile from 1474 to 1504', false, true, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 14, '{"name": "Isabella I of Castile", "full_name": "Isabel I de Castilla, \"la Católica\"", "profession": "Queen", "secondary": "", "category": "Royalty", "gender": "f", "nationality": "Castilian", "country": "Spain", "region": "Europe", "language": "Spanish", "born": "1451-04-22", "died": "1504-11-26", "approx_age": null, "age_note": "", "known_for": "Catholic Monarchs", "description": "Queen of Castile from 1474 to 1504", "stage_name": false, "led_country": true, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('penelope-cruz', 'Penélope Cruz', 'Penélope Cruz Sánchez', 'Actress', '', 'Film & TV', 'f', 'Spanish', 'Spain', 'Europe', 'Spanish', '1974-04-28', null, null, '', 'Vicky Cristina Barcelona', 'Actress, Oscar winner for Vicky Cristina Barcelona', false, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 15, '{"name": "Penélope Cruz", "full_name": "Penélope Cruz Sánchez", "profession": "Actress", "secondary": "", "category": "Film & TV", "gender": "f", "nationality": "Spanish", "country": "Spain", "region": "Europe", "language": "Spanish", "born": "1974-04-28", "died": null, "approx_age": null, "age_note": "", "known_for": "Vicky Cristina Barcelona", "description": "Actress, Oscar winner for Vicky Cristina Barcelona", "stage_name": false, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('young-miko', 'Young Miko', 'María Victoria Ramírez de Arellano Cardona', 'Singer', 'Rapper', 'Music', 'f', 'Puerto Rican', 'Puerto Rico', 'Latin America', 'Spanish', '1998-11-08', null, null, '', 'Latin trap', 'Rapper and singer', true, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 16, '{"name": "Young Miko", "full_name": "María Victoria Ramírez de Arellano Cardona", "profession": "Singer", "secondary": "Rapper", "category": "Music", "gender": "f", "nationality": "Puerto Rican", "country": "Puerto Rico", "region": "Latin America", "language": "Spanish", "born": "1998-11-08", "died": null, "approx_age": null, "age_note": "", "known_for": "Latin trap", "description": "Rapper and singer", "stage_name": true, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('charli-xcx', 'Charli XCX', 'Charlotte Emma Aitchison', 'Singer', 'Songwriter', 'Music', 'f', 'British', 'UK', 'Europe', 'English', '1992-08-02', null, null, '', 'Electropop', 'Singer and songwriter', true, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 17, '{"name": "Charli XCX", "full_name": "Charlotte Emma Aitchison", "profession": "Singer", "secondary": "Songwriter", "category": "Music", "gender": "f", "nationality": "British", "country": "UK", "region": "Europe", "language": "English", "born": "1992-08-02", "died": null, "approx_age": null, "age_note": "", "known_for": "Electropop", "description": "Singer and songwriter", "stage_name": true, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('cristiano-ronaldo', 'Cristiano Ronaldo', 'Cristiano Ronaldo dos Santos Aveiro', 'Footballer', '', 'Sports', 'm', 'Portuguese', 'Portugal', 'Europe', 'Portuguese', '1985-02-05', null, null, '', 'Football, Real Madrid, Portugal', 'Euro 2016 winner with Portugal', false, false, true, 'unknown', 'unknown', 'unknown', '{}'::text[], 18, '{"name": "Cristiano Ronaldo", "full_name": "Cristiano Ronaldo dos Santos Aveiro", "profession": "Footballer", "secondary": "", "category": "Sports", "gender": "m", "nationality": "Portuguese", "country": "Portugal", "region": "Europe", "language": "Portuguese", "born": "1985-02-05", "died": null, "approx_age": null, "age_note": "", "known_for": "Football, Real Madrid, Portugal", "description": "Euro 2016 winner with Portugal", "stage_name": false, "led_country": false, "athlete": true, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('barack-obama', 'Barack Obama', 'Barack Hussein Obama II', 'Politician', '', 'Politics', 'm', 'American', 'USA', 'North America', 'English', '1961-08-04', null, null, '', 'US presidency', 'US president from 2009 to 2017', false, true, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 19, '{"name": "Barack Obama", "full_name": "Barack Hussein Obama II", "profession": "Politician", "secondary": "", "category": "Politics", "gender": "m", "nationality": "American", "country": "USA", "region": "North America", "language": "English", "born": "1961-08-04", "died": null, "approx_age": null, "age_note": "", "known_for": "US presidency", "description": "US president from 2009 to 2017", "stage_name": false, "led_country": true, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('dwayne-johnson', 'Dwayne Johnson', 'Dwayne Douglas Johnson', 'Actor', 'Professional wrestler', 'Film & TV', 'm', 'American', 'USA', 'North America', 'English', '1972-05-02', null, null, '', 'The Rock', 'Actor and professional wrestler', false, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 20, '{"name": "Dwayne Johnson", "full_name": "Dwayne Douglas Johnson", "profession": "Actor", "secondary": "Professional wrestler", "category": "Film & TV", "gender": "m", "nationality": "American", "country": "USA", "region": "North America", "language": "English", "born": "1972-05-02", "died": null, "approx_age": null, "age_note": "", "known_for": "The Rock", "description": "Actor and professional wrestler", "stage_name": false, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('mrbeast', 'MrBeast', 'James Stephen "Jimmy" Donaldson', 'YouTuber', '', 'Internet', 'm', 'American', 'USA', 'North America', 'English', '1998-05-07', null, null, '', 'YouTube challenges', 'YouTuber', true, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 21, '{"name": "MrBeast", "full_name": "James Stephen \"Jimmy\" Donaldson", "profession": "YouTuber", "secondary": "", "category": "Internet", "gender": "m", "nationality": "American", "country": "USA", "region": "North America", "language": "English", "born": "1998-05-07", "died": null, "approx_age": null, "age_note": "", "known_for": "YouTube challenges", "description": "YouTuber", "stage_name": true, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('harry-styles', 'Harry Styles', 'Harry Edward Styles', 'Singer', '', 'Music', 'm', 'British', 'UK', 'Europe', 'English', '1994-02-01', null, null, '', 'One Direction', 'Singer, solo and with One Direction', false, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 22, '{"name": "Harry Styles", "full_name": "Harry Edward Styles", "profession": "Singer", "secondary": "", "category": "Music", "gender": "m", "nationality": "British", "country": "UK", "region": "Europe", "language": "English", "born": "1994-02-01", "died": null, "approx_age": null, "age_note": "", "known_for": "One Direction", "description": "Singer, solo and with One Direction", "stage_name": false, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('tom-holland', 'Tom Holland', 'Thomas Stanley Holland', 'Actor', '', 'Film & TV', 'm', 'British', 'UK', 'Europe', 'English', '1996-06-01', null, null, '', 'Spider-Man', 'Actor, known for playing Spider-Man', false, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 23, '{"name": "Tom Holland", "full_name": "Thomas Stanley Holland", "profession": "Actor", "secondary": "", "category": "Film & TV", "gender": "m", "nationality": "British", "country": "UK", "region": "Europe", "language": "English", "born": "1996-06-01", "died": null, "approx_age": null, "age_note": "", "known_for": "Spider-Man", "description": "Actor, known for playing Spider-Man", "stage_name": false, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('beyonce', 'Beyoncé', 'Beyoncé Giselle Knowles-Carter', 'Singer', '', 'Music', 'f', 'American', 'USA', 'North America', 'English', '1981-09-04', null, null, '', 'Destiny''s Child', 'Singer, solo and with Destiny''s Child', false, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 24, '{"name": "Beyoncé", "full_name": "Beyoncé Giselle Knowles-Carter", "profession": "Singer", "secondary": "", "category": "Music", "gender": "f", "nationality": "American", "country": "USA", "region": "North America", "language": "English", "born": "1981-09-04", "died": null, "approx_age": null, "age_note": "", "known_for": "Destiny''s Child", "description": "Singer, solo and with Destiny''s Child", "stage_name": false, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('rihanna', 'Rihanna', 'Robyn Rihanna Fenty', 'Singer', 'Businesswoman', 'Music', 'f', 'Barbadian', 'Barbados', 'Caribbean', 'English', '1988-02-20', null, null, '', 'Fenty Beauty', 'Singer and founder of Fenty Beauty', false, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 25, '{"name": "Rihanna", "full_name": "Robyn Rihanna Fenty", "profession": "Singer", "secondary": "Businesswoman", "category": "Music", "gender": "f", "nationality": "Barbadian", "country": "Barbados", "region": "Caribbean", "language": "English", "born": "1988-02-20", "died": null, "approx_age": null, "age_note": "", "known_for": "Fenty Beauty", "description": "Singer and founder of Fenty Beauty", "stage_name": false, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('zendaya', 'Zendaya', 'Zendaya Maree Stoermer Coleman', 'Actress', '', 'Film & TV', 'f', 'American', 'USA', 'North America', 'English', '1996-09-01', null, null, '', 'Euphoria, Dune', 'Actress, known for Euphoria and Dune', false, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 26, '{"name": "Zendaya", "full_name": "Zendaya Maree Stoermer Coleman", "profession": "Actress", "secondary": "", "category": "Film & TV", "gender": "f", "nationality": "American", "country": "USA", "region": "North America", "language": "English", "born": "1996-09-01", "died": null, "approx_age": null, "age_note": "", "known_for": "Euphoria, Dune", "description": "Actress, known for Euphoria and Dune", "stage_name": false, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('billie-eilish', 'Billie Eilish', 'Billie Eilish Pirate Baird O''Connell', 'Singer', 'Songwriter', 'Music', 'f', 'American', 'USA', 'North America', 'English', '2001-12-18', null, null, '', 'Alternative pop', 'Singer and songwriter', false, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 27, '{"name": "Billie Eilish", "full_name": "Billie Eilish Pirate Baird O''Connell", "profession": "Singer", "secondary": "Songwriter", "category": "Music", "gender": "f", "nationality": "American", "country": "USA", "region": "North America", "language": "English", "born": "2001-12-18", "died": null, "approx_age": null, "age_note": "", "known_for": "Alternative pop", "description": "Singer and songwriter", "stage_name": false, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('shakira', 'Shakira', 'Shakira Isabel Mebarak Ripoll', 'Singer', 'Songwriter', 'Music', 'f', 'Colombian', 'Colombia', 'Latin America', 'Spanish, English', '1977-02-02', null, null, '', 'Latin pop', 'Singer and songwriter', false, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 28, '{"name": "Shakira", "full_name": "Shakira Isabel Mebarak Ripoll", "profession": "Singer", "secondary": "Songwriter", "category": "Music", "gender": "f", "nationality": "Colombian", "country": "Colombia", "region": "Latin America", "language": "Spanish, English", "born": "1977-02-02", "died": null, "approx_age": null, "age_note": "", "known_for": "Latin pop", "description": "Singer and songwriter", "stage_name": false, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb),
  ('jenna-ortega', 'Jenna Ortega', 'Jenna Marie Ortega', 'Actress', '', 'Film & TV', 'f', 'American', 'USA', 'North America', 'English', '2002-09-27', null, null, '', 'Wednesday', 'Actress, known for Wednesday', false, false, false, 'unknown', 'unknown', 'unknown', '{}'::text[], 29, '{"name": "Jenna Ortega", "full_name": "Jenna Marie Ortega", "profession": "Actress", "secondary": "", "category": "Film & TV", "gender": "f", "nationality": "American", "country": "USA", "region": "North America", "language": "English", "born": "2002-09-27", "died": null, "approx_age": null, "age_note": "", "known_for": "Wednesday", "description": "Actress, known for Wednesday", "stage_name": false, "led_country": false, "athlete": false, "hair_color": "unknown", "hair_length": "unknown", "facial_hair": "unknown", "traits": [], "photo_path": null}'::jsonb)
on conflict (id) do nothing;

create or replace function gw_private.finish(p_room uuid, p_winner smallint, p_ending text, p_guessed text)
returns void language plpgsql security definer set search_path = '' as $$
declare st public.game_public_state; s jsonb; sn jsonb; wn text; ln text; q int; wq int;
begin
  select * into st from public.game_public_state where room_id = p_room;
  select jsonb_object_agg(seat::text, secret) into s from public.player_private_state where room_id = p_room and match_no = st.match_no;
  -- names as they were in THIS match, so later edits never change old results
  select jsonb_object_agg(p.seat::text, coalesce((select e ->> 'name' from jsonb_array_elements(coalesce(st.roster, '[]')) e where e ->> 'id' = p.secret), p.secret))
    into sn from public.player_private_state p where p.room_id = p_room and p.match_no = st.match_no;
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
                                   winner_questions, ending, guessed, secrets, secret_names, duration_secs)
  values (p_room, st.match_no, p_winner, wn, ln, st.turn_no / 2 + 1, q, wq, p_ending, p_guessed, s, sn,
          extract(epoch from now() - st.started_at)::int)
  on conflict (room_id, match_no) do nothing;
end $$;

-- Same as before, plus the match's frozen roster.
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
      'match_no', st.match_no, 'phase', st.phase, 'board', st.board_order, 'roster', st.roster, 'first_seat', st.first_seat,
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

-- Eliminations and guesses are checked against THIS match's board, not the live roster.
create or replace function public.gw_set_eliminated(p_room uuid, p_ids text[], p_seq bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s smallint := gw_private.my_seat(p_room, false); st public.game_public_state; mine public.player_private_state; clean text[];
begin
  select * into st from public.game_public_state where room_id = p_room;
  if st.phase <> 'playing' then perform gw_private.fail('NO_ACTIVE_MATCH'); end if;
  select * into mine from public.player_private_state
   where room_id = p_room and seat = s and match_no = st.match_no for update;
  if mine.room_id is null then perform gw_private.fail('NO_ACTIVE_MATCH'); end if;
  if exists (select 1 from unnest(coalesce(p_ids,'{}')) x where x <> all(st.board_order)) then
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

create or replace function public.gw_guess(p_room uuid, p_character text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s smallint := gw_private.my_seat(p_room); st public.game_public_state; target text;
begin
  select * into st from public.game_public_state where room_id = p_room;
  if st.phase = 'finished' then return jsonb_build_object('ok', true); end if;
  if st.phase <> 'playing' then perform gw_private.fail('NO_ACTIVE_MATCH'); end if;
  if st.current_seat <> s then perform gw_private.fail('NOT_YOUR_TURN'); end if;
  if st.pending_question is not null then perform gw_private.fail('QUESTION_PENDING'); end if;
  if p_character is null or p_character <> all(st.board_order) then perform gw_private.fail('UNKNOWN_CHARACTER'); end if;
  select secret into target from public.player_private_state where room_id = p_room and seat = 3 - s and match_no = st.match_no;
  if target = p_character then
    perform gw_private.finish(p_room, s, 'correct_guess', p_character);
  else
    perform gw_private.finish(p_room, (3 - s)::smallint, 'wrong_guess', p_character);
  end if;
  perform gw_private.touch(p_room);
  return jsonb_build_object('ok', true);
end $$;

-- The old hard-coded list is no longer used by anything.
drop function if exists gw_private.board_order();
drop function if exists gw_private.characters();

-- ---------------------------------------------------------------------
-- Public roster API
-- ---------------------------------------------------------------------
create or replace function public.gw_get_roster() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := gw_private.uid(); e gw_private.editors;
begin
  select * into e from gw_private.editors where user_id = u;
  return jsonb_build_object(
    'version', (select version from gw_private.roster_meta where id = 1),
    'characters', (select coalesce(jsonb_agg(gw_private.char_public(c) order by c.sort, c.id), '[]') from public.game_characters c),
    'me', jsonb_build_object('editor', e.user_id is not null, 'owner', e.role = 'owner', 'name', e.name));
end $$;

create or replace function public.gw_claim_editor(p_code text, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := gw_private.uid(); n text := gw_private.clean_name(p_name); salt text; hash text;
begin
  if (select count(*) from gw_private.claim_attempts where user_id = u and at > now() - interval '1 hour') >= 8 then
    perform gw_private.fail('TOO_MANY_ATTEMPTS');
  end if;
  insert into gw_private.claim_attempts (user_id) values (u);
  select value into salt from gw_private.settings where key = 'editor_code_salt';
  select value into hash from gw_private.settings where key = 'editor_code_hash';
  if hash is null then perform gw_private.fail('EDITOR_CODE_NOT_SET'); end if;
  -- a wrong code is returned, not raised: raising would also undo the attempt we just recorded
  if encode(sha256(convert_to(salt || upper(btrim(coalesce(p_code,''))), 'UTF8')), 'hex') <> hash then
    return jsonb_build_object('editor', false, 'error', 'WRONG_CODE');
  end if;
  insert into gw_private.editors (user_id, name, role, added_by) values (u, n, 'owner', u)
    on conflict (user_id) do update set role = 'owner', name = excluded.name;
  return jsonb_build_object('editor', true, 'owner', true, 'name', n);
end $$;

-- An owner gives edit access to the other player of a room they are both in.
create or replace function public.gw_grant_editor(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := gw_private.uid(); r uuid; s smallint; o record;
begin
  if not exists (select 1 from gw_private.editors where user_id = u and role = 'owner') then perform gw_private.fail('NOT_OWNER'); end if;
  select id into r from public.game_rooms where code = upper(btrim(coalesce(p_code,'')));
  select seat into s from public.room_players where room_id = r and user_id = u and left_at is null;
  if s is null then perform gw_private.fail('NOT_IN_ROOM'); end if;
  select user_id, name into o from public.room_players where room_id = r and seat = 3 - s;
  if o.user_id is null then perform gw_private.fail('WAITING_FOR_OPPONENT'); end if;
  insert into gw_private.editors (user_id, name, role, added_by) values (o.user_id, o.name, 'editor', u)
    on conflict (user_id) do nothing;
  return jsonb_build_object('name', o.name);
end $$;

create or replace function public.gw_list_editors() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from gw_private.editors where user_id = gw_private.uid() and role = 'owner') then perform gw_private.fail('NOT_OWNER'); end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('ref', ref, 'name', name, 'role', role, 'added_at', added_at,
            'me', user_id = auth.uid()) order by added_at), '[]') from gw_private.editors);
end $$;

create or replace function public.gw_revoke_editor(p_ref uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from gw_private.editors where user_id = gw_private.uid() and role = 'owner') then perform gw_private.fail('NOT_OWNER'); end if;
  delete from gw_private.editors where ref = p_ref and role = 'editor';
  return jsonb_build_object('ok', true);
end $$;

-- Create (p_version null) or update (p_version = the version you loaded).
create or replace function public.gw_save_character(p_id text, p_data jsonb, p_version int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := gw_private.uid(); old public.game_characters; n public.game_characters; d jsonb;
        allowed text[] := array['name','full_name','profession','secondary','category','gender','nationality','country','region',
          'language','born','died','approx_age','age_note','known_for','description','stage_name','led_country','athlete',
          'hair_color','hair_length','facial_hair','traits','photo_path'];
begin
  if not gw_private.is_editor() then perform gw_private.fail('NOT_EDITOR'); end if;
  if p_id is null or p_id !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or char_length(p_id) > 48 then perform gw_private.fail('BAD_FIELD:id'); end if;
  select coalesce(jsonb_object_agg(key, value), '{}') into d from jsonb_each(coalesce(p_data, '{}')) where key = any(allowed);
  select * into old from public.game_characters where id = p_id for update;
  if p_version is null then
    if old.id is not null then perform gw_private.fail('ID_TAKEN'); end if;
    old.id := p_id; old.active := true; old.traits := '{}'; old.region := ''; old.hair_color := 'unknown'; old.hair_length := 'unknown'; old.facial_hair := 'unknown';
    old.stage_name := false; old.led_country := false; old.athlete := false;
  else
    if old.id is null then perform gw_private.fail('NO_SUCH_CHARACTER'); end if;
    if old.version <> p_version then perform gw_private.fail('CHANGED_ELSEWHERE'); end if;
  end if;
  begin
    n := jsonb_populate_record(old, d);
  exception when others then perform gw_private.fail('BAD_FIELD:value');
  end;
  n.id := old.id; n.active := old.active;
  return gw_private.store_character(case when p_version is null then null else old end, n, p_version is null);
end $$;

create or replace function public.gw_set_character_active(p_id text, p_active boolean, p_version int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old public.game_characters; n public.game_characters;
begin
  if not gw_private.is_editor() then perform gw_private.fail('NOT_EDITOR'); end if;
  perform 1 from public.game_characters where active for update;   -- one roster change at a time
  select * into old from public.game_characters where id = p_id for update;
  if old.id is null then perform gw_private.fail('NO_SUCH_CHARACTER'); end if;
  if old.version <> p_version then perform gw_private.fail('CHANGED_ELSEWHERE'); end if;
  if not coalesce(p_active, false) and old.active and (select count(*) from public.game_characters where active) <= 2 then
    perform gw_private.fail('ROSTER_TOO_SMALL');
  end if;
  n := old; n.active := coalesce(p_active, false);
  return gw_private.store_character(old, n, false);
end $$;

create or replace function public.gw_reset_character(p_id text, p_version int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare old public.game_characters; n public.game_characters;
begin
  if not gw_private.is_editor() then perform gw_private.fail('NOT_EDITOR'); end if;
  select * into old from public.game_characters where id = p_id for update;
  if old.id is null then perform gw_private.fail('NO_SUCH_CHARACTER'); end if;
  if old.defaults is null then perform gw_private.fail('NO_DEFAULT'); end if;
  if old.version <> p_version then perform gw_private.fail('CHANGED_ELSEWHERE'); end if;
  n := jsonb_populate_record(old, old.defaults);
  n.id := old.id; n.active := old.active;
  return gw_private.store_character(old, n, false);
end $$;

create or replace function public.gw_character_history(p_id text, p_limit int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not gw_private.is_editor() then perform gw_private.fail('NOT_EDITOR'); end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('character_id', character_id, 'character_name', character_name, 'field', field,
            'old', old_value, 'new', new_value, 'by', changed_by_name, 'at', changed_at) order by changed_at desc, id desc), '[]')
          from (select * from public.game_character_changes where p_id is null or character_id = p_id
                order by changed_at desc, id desc limit least(greatest(coalesce(p_limit, 100), 1), 300)) x);
end $$;

-- ---------------------------------------------------------------------
-- Photos: public bucket (anyone with the link can view, like the game itself);
-- only editors can upload, only new files, never overwrite or delete.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('gw-photos', 'gw-photos', true, 2097152, array['image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg'];

drop policy if exists "gw editors upload photos" on storage.objects;
create policy "gw editors upload photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'gw-photos' and gw_private.is_editor()
              and name ~ '^[a-z0-9]+(-[a-z0-9]+)*/[0-9]{10,16}\.jpg$');

-- Live "roster changed" signal for everyone signed in (carries only a version number).
drop policy if exists "gw roster listen" on realtime.messages;
create policy "gw roster listen" on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast' and (select realtime.topic()) = 'gw-roster');

-- ---------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------
revoke all on all functions in schema gw_private from public, anon, authenticated;
grant execute on function gw_private.is_member(uuid), gw_private.is_member_topic(text), gw_private.is_editor() to authenticated;
revoke all on function public.gw_get_roster(), public.gw_claim_editor(text, text), public.gw_grant_editor(text),
  public.gw_list_editors(), public.gw_revoke_editor(uuid), public.gw_save_character(text, jsonb, int),
  public.gw_set_character_active(text, boolean, int), public.gw_reset_character(text, int), public.gw_character_history(text, int),
  public.gw_set_eliminated(uuid, text[], bigint), public.gw_guess(uuid, text)
  from public, anon;
grant execute on function public.gw_get_roster(), public.gw_claim_editor(text, text), public.gw_grant_editor(text),
  public.gw_list_editors(), public.gw_revoke_editor(uuid), public.gw_save_character(text, jsonb, int),
  public.gw_set_character_active(text, boolean, int), public.gw_reset_character(text, int), public.gw_character_history(text, int),
  public.gw_set_eliminated(uuid, text[], bigint), public.gw_guess(uuid, text)
  to authenticated;
