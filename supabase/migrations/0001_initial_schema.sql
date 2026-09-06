-- =====================================================================
--  FOOTBALL MANAGER — базовая схема базы данных
--  Postgres (Supabase). Комментарии на русском для учебного проекта.
-- =====================================================================
--  Порядок таблиц:
--    1. profiles        — менеджер (пользователь)
--    2. clubs           — клуб пользователя
--    3. players         — игроки со статами
--    4. formations      — справочник схем (4-4-2, 4-3-3, ...)
--    5. tactics         — тактика клуба (схема + стиль игры)
--    6. lineup_slots    — кто на какой позиции в составе
--    7. sub_rules       — условные замены (ЕСЛИ -> ТО)
--    8. leagues/seasons — лига и сезон
--    9. fixtures        — матчи (расписание + счёт)
--   10. match_events    — лента событий матча
-- =====================================================================

-- Включаем расширение для генерации UUID
create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------
-- ENUM-типы (перечисления) — фиксированные наборы значений
-- ---------------------------------------------------------------------

-- Позиция игрока (общая роль)
create type position_type as enum ('GK', 'DEF', 'MID', 'FWD');

-- Конкретная позиция на поле (для схем)
create type slot_code as enum (
  'GK',
  'LB','LCB','CB','RCB','RB',        -- защита
  'LWB','RWB',                       -- латерали
  'CDM','LCM','CM','RCM','CAM',      -- центр полузащиты
  'LM','RM','LW','RW',               -- фланги
  'LST','ST','RST','CF'              -- нападение
);

-- Стиль игры (тактика)
create type tactic_style as enum (
  'possession',    -- владение мячом
  'quick_attack',  -- быстрые атаки / контратаки
  'long_ball',     -- длинный пас
  'high_press',    -- высокий прессинг
  'park_the_bus'   -- игра от обороны
);

-- Статус матча
create type match_status as enum ('scheduled', 'live', 'finished');

-- Тип события в матче
create type event_type as enum (
  'kickoff', 'goal', 'shot', 'save', 'yellow_card', 'red_card',
  'injury', 'substitution', 'halftime', 'fulltime', 'chance'
);

-- Условие срабатывания правила замены
create type trigger_condition as enum (
  'injury',        -- травма игрока
  'red_card',      -- удаление
  'losing_after',  -- проигрываю после X минуты
  'winning_after', -- выигрываю после X минуты
  'minute'         -- просто на минуте X
);

-- =====================================================================
-- 1. PROFILES — менеджер. Связан 1-к-1 с Supabase auth.users
-- =====================================================================
create table profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  username    text unique not null,
  created_at  timestamptz not null default now()
);

-- =====================================================================
-- 2. CLUBS — клуб. У одного пользователя один клуб.
-- =====================================================================
create table clubs (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references profiles(id) on delete cascade,
  name         text not null,
  short_name   text not null,                 -- аббревиатура на форме/крест
  primary_color   text not null default '#e8eef2',
  secondary_color text not null default '#d7263d',
  budget       bigint not null default 5000000,  -- бюджет на трансферы
  reputation   int not null default 50,           -- репутация клуба 0..100
  created_at   timestamptz not null default now(),
  unique (owner_id)                               -- один клуб на пользователя
);

-- =====================================================================
-- 3. PLAYERS — игроки. Принадлежат клубу; club_id NULL = свободный агент.
-- =====================================================================
create table players (
  id            uuid primary key default gen_random_uuid(),
  club_id       uuid references clubs(id) on delete set null,
  first_name    text not null,
  last_name     text not null,
  age           int not null check (age between 15 and 45),
  position      position_type not null,        -- основная роль
  preferred_slot slot_code not null,           -- любимая позиция

  -- Характеристики 1..99 (как в футбольных менеджерах)
  pace          int not null default 50 check (pace between 1 and 99),
  shooting      int not null default 50 check (shooting between 1 and 99),
  passing       int not null default 50 check (passing between 1 and 99),
  dribbling     int not null default 50 check (dribbling between 1 and 99),
  defending     int not null default 50 check (defending between 1 and 99),
  physical      int not null default 50 check (physical between 1 and 99),
  goalkeeping   int not null default 50 check (goalkeeping between 1 and 99),

  -- Состояние
  stamina       int not null default 100 check (stamina between 0 and 100), -- запас сил
  morale        int not null default 75 check (morale between 0 and 100),
  is_injured    boolean not null default false,
  injury_until  timestamptz,                   -- до какого времени травмирован

  market_value  bigint not null default 100000, -- рыночная стоимость
  created_at    timestamptz not null default now()
);

create index idx_players_club on players(club_id);

-- =====================================================================
-- 4. FORMATIONS — справочник схем. Заполняется сидом.
--    slots хранит массив позиций схемы в JSON (код + координаты на поле).
-- =====================================================================
create table formations (
  id      text primary key,                    -- '4-4-2', '4-3-3', ...
  name    text not null,
  -- [{ "slot":"GK", "x":0.05, "y":0.5 }, ...]  x,y в долях поля 0..1
  slots   jsonb not null
);

-- =====================================================================
-- 5. TACTICS — тактика клуба: выбранная схема + стиль игры + параметры.
-- =====================================================================
create table tactics (
  club_id        uuid primary key references clubs(id) on delete cascade,
  formation_id   text not null references formations(id),
  style          tactic_style not null default 'possession',
  defensive_line int not null default 50 check (defensive_line between 0 and 100), -- низкая..высокая
  tempo          int not null default 50 check (tempo between 0 and 100),          -- медленно..быстро
  aggression     int not null default 50 check (aggression between 0 and 100),     -- отбор мягко..жёстко
  updated_at     timestamptz not null default now()
);

-- =====================================================================
-- 6. LINEUP_SLOTS — расстановка: какой игрок на какой позиции схемы.
--    is_starter = true (11 в основе) или false (на скамейке).
-- =====================================================================
create table lineup_slots (
  id         uuid primary key default gen_random_uuid(),
  club_id    uuid not null references clubs(id) on delete cascade,
  player_id  uuid not null references players(id) on delete cascade,
  slot       slot_code,                         -- позиция в схеме (NULL для запасных)
  is_starter boolean not null default false,
  order_no   int not null default 0,            -- порядок на скамейке
  unique (club_id, player_id)
);

create index idx_lineup_club on lineup_slots(club_id);

-- =====================================================================
-- 7. SUB_RULES — условные замены (ЕСЛИ -> ТО). Ядро проекта.
--    Пример: ЕСЛИ травма -> выпустить игрока той же позиции.
--    Пример: ЕСЛИ проигрываю после 70' -> убрать защитника, выпустить FWD.
-- =====================================================================
create table sub_rules (
  id            uuid primary key default gen_random_uuid(),
  club_id       uuid not null references clubs(id) on delete cascade,
  priority      int not null default 0,          -- порядок проверки (меньше = раньше)
  condition     trigger_condition not null,
  minute        int check (minute between 0 and 120), -- для *_after / minute
  -- Кого убрать / кого выпустить / новая схема
  out_player_id uuid references players(id) on delete cascade,
  in_player_id  uuid references players(id) on delete cascade,
  out_position  position_type,                   -- если убрать «любого этой позиции»
  new_formation_id text references formations(id), -- опц. смена схемы
  is_active     boolean not null default true,
  created_at    timestamptz not null default now()
);

create index idx_subrules_club on sub_rules(club_id, priority);

-- =====================================================================
-- 8. LEAGUES / SEASONS — лига и сезон
-- =====================================================================
create table leagues (
  id     uuid primary key default gen_random_uuid(),
  name   text not null,
  created_at timestamptz not null default now()
);

create table seasons (
  id         uuid primary key default gen_random_uuid(),
  league_id  uuid not null references leagues(id) on delete cascade,
  number     int not null default 1,
  is_current boolean not null default true,
  starts_at  timestamptz not null default now()
);

-- Кто участвует в сезоне (клуб <-> сезон)
create table season_clubs (
  season_id uuid not null references seasons(id) on delete cascade,
  club_id   uuid not null references clubs(id) on delete cascade,
  points    int not null default 0,
  played    int not null default 0,
  won       int not null default 0,
  drawn     int not null default 0,
  lost      int not null default 0,
  gf        int not null default 0,   -- забито
  ga        int not null default 0,   -- пропущено
  primary key (season_id, club_id)
);

-- =====================================================================
-- 9. FIXTURES — матчи. Планировщик берёт scheduled и симулирует.
-- =====================================================================
create table fixtures (
  id           uuid primary key default gen_random_uuid(),
  season_id    uuid not null references seasons(id) on delete cascade,
  round        int not null default 1,
  home_club_id uuid not null references clubs(id) on delete cascade,
  away_club_id uuid not null references clubs(id) on delete cascade,
  scheduled_at timestamptz not null,             -- когда сервер начнёт симуляцию
  status       match_status not null default 'scheduled',
  home_score   int not null default 0,
  away_score   int not null default 0,
  -- Снимок тактик/составов на момент матча (чтобы правки после не влияли)
  snapshot     jsonb,
  seed         bigint,                            -- зерно ГПСЧ для воспроизводимости
  created_at   timestamptz not null default now()
);

create index idx_fixtures_status on fixtures(status, scheduled_at);

-- =====================================================================
-- 10. MATCH_EVENTS — лента событий. Фронт проигрывает её как «живой» матч.
-- =====================================================================
create table match_events (
  id         uuid primary key default gen_random_uuid(),
  fixture_id uuid not null references fixtures(id) on delete cascade,
  minute     int not null,                       -- игровая минута 0..90(+)
  type       event_type not null,
  club_id    uuid references clubs(id),          -- чьё событие
  player_id  uuid references players(id),
  detail     jsonb,                              -- доп. данные (координаты, ассистент...)
  created_at timestamptz not null default now()
);

create index idx_events_fixture on match_events(fixture_id, minute);
