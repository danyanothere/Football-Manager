-- =====================================================================
--  MULTIPLAYER MATCHDAY — server-authoritative lifecycle.
--  Фаза 1: submissions, приватный результат, view-states, notifications,
--  идемпотентные финансы, lifecycle-статусы, privacy RLS.
--  Безопасно для повторного запуска и обратно-совместимо (ничего не удаляет).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. FIXTURES — колонки жизненного цикла (status enum оставляем как есть)
-- ---------------------------------------------------------------------
alter table fixtures add column if not exists lifecycle text not null default 'scheduled';
alter table fixtures add column if not exists kind text not null default 'league'; -- league | friendly
alter table fixtures add column if not exists home_ready_at timestamptz;
alter table fixtures add column if not exists away_ready_at timestamptz;
alter table fixtures add column if not exists ready_deadline_at timestamptz;
alter table fixtures add column if not exists published_at timestamptz;

-- Проставим lifecycle существующим фикстурам по старому status
update fixtures set lifecycle = 'published'  where status = 'finished'  and lifecycle = 'scheduled';
update fixtures set lifecycle = 'simulating' where status = 'live'      and lifecycle = 'scheduled';
update fixtures set published_at = coalesce(published_at, created_at) where status = 'finished' and published_at is null;

create index if not exists idx_fixtures_lifecycle on fixtures(lifecycle, ready_deadline_at);

-- ---------------------------------------------------------------------
-- 2. FIXTURE_SUBMISSIONS — зафиксированное решение менеджера на матч.
--    Снимок состава+тактики. Одна запись на (fixture, club).
-- ---------------------------------------------------------------------
create table if not exists fixture_submissions (
  id           uuid primary key default gen_random_uuid(),
  fixture_id   uuid not null references fixtures(id) on delete cascade,
  club_id      uuid not null references clubs(id) on delete cascade,
  user_id      uuid references profiles(id) on delete set null, -- null для ботов
  is_bot       boolean not null default false,
  auto         boolean not null default false, -- true = дедлайн-фолбэк
  formation_id text,
  tactics      jsonb not null default '{}'::jsonb,  -- style, defensive_line, tempo, aggression
  starters     jsonb not null default '[]'::jsonb,  -- [{player_id, slot}]
  bench        jsonb not null default '[]'::jsonb,  -- [player_id]
  sub_rules    jsonb not null default '[]'::jsonb,
  submitted_at timestamptz not null default now(),
  unique (fixture_id, club_id)
);
create index if not exists idx_submissions_fixture on fixture_submissions(fixture_id);

-- ---------------------------------------------------------------------
-- 3. FIXTURE_SIMULATIONS — приватный результат/таймлайн.
--    ТОЛЬКО service_role. Клиент не читает счёт до публикации.
-- ---------------------------------------------------------------------
create table if not exists fixture_simulations (
  fixture_id  uuid primary key references fixtures(id) on delete cascade,
  home_score  int not null,
  away_score  int not null,
  seed        bigint not null,
  stats       jsonb,           -- { home, away }
  lineups     jsonb,           -- позиционированные составы для вьюера
  factors     jsonb,           -- структурные факторы результата (§26)
  ratings     jsonb,           -- { player_id: rating }
  simulated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 4. MATCH_VIEW_STATES — кто из участников досмотрел / пропустил.
-- ---------------------------------------------------------------------
create table if not exists match_view_states (
  id           uuid primary key default gen_random_uuid(),
  fixture_id   uuid not null references fixtures(id) on delete cascade,
  user_id      uuid not null references profiles(id) on delete cascade,
  started_at   timestamptz not null default now(),
  completed_at timestamptz,
  skipped_at   timestamptz,
  unique (fixture_id, user_id)
);

-- ---------------------------------------------------------------------
-- 5. NOTIFICATIONS — inbox (UI в фазе 2, пишем уже сейчас).
-- ---------------------------------------------------------------------
create table if not exists notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  type       text not null,
  title      text not null,
  body       text,
  href       text,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_notifications_user on notifications(user_id, created_at desc);

-- ---------------------------------------------------------------------
-- 6. ИДЕМПОТЕНТНЫЕ ФИНАНСЫ — привязка транзакции к матчу.
--    unique(type, fixture_id, club_id): один reward/income/wage на матч.
--    NULL fixture_id (спонсор/тренировка/трансфер) не конфликтует (NULL distinct).
-- ---------------------------------------------------------------------
alter table transactions add column if not exists fixture_id uuid references fixtures(id) on delete set null;
create unique index if not exists uq_tx_fixture on transactions(type, fixture_id, club_id)
  where fixture_id is not null;

-- ---------------------------------------------------------------------
-- 7. PLAYERS — опциональный аватар (фаза 4, колонка сейчас чтобы не мигрировать позже)
-- ---------------------------------------------------------------------
alter table players add column if not exists avatar_url text;

-- =====================================================================
-- 8. RLS — приватность результата и submissions
-- =====================================================================
alter table fixture_submissions enable row level security;
alter table fixture_simulations enable row level security;
alter table match_view_states   enable row level security;
alter table notifications        enable row level security;

-- SUBMISSIONS: участник видит ТОЛЬКО свою submission (не соперника до матча).
drop policy if exists "submissions read own" on fixture_submissions;
create policy "submissions read own" on fixture_submissions
  for select using (club_id in (select id from clubs where owner_id = auth.uid()));
-- Запись только через сервер (service_role обходит RLS) — клиентских insert-политик нет.

-- SIMULATIONS: клиенту НЕДОСТУПНЫ (никаких политик = deny). Только service_role.

-- VIEW STATES: пользователь видит и меняет только свои.
drop policy if exists "view_states own" on match_view_states;
create policy "view_states own" on match_view_states
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- NOTIFICATIONS: пользователь видит и обновляет только свои.
drop policy if exists "notifications read own" on notifications;
create policy "notifications read own" on notifications
  for select using (user_id = auth.uid());
drop policy if exists "notifications update own" on notifications;
create policy "notifications update own" on notifications
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- MATCH_EVENTS: прямое чтение разрешено ТОЛЬКО для опубликованных матчей
-- (история публична, §50). Для идущего/скрытого матча таймлайн отдаётся
-- лишь через защищённый API /api/match/[id]/events?upTo=N (service_role,
-- проверка участника). Иначе клиент SELECT'ом вытащил бы будущие голы.
drop policy if exists "events read all" on match_events;
drop policy if exists "events read published" on match_events;
create policy "events read published" on match_events
  for select using (
    fixture_id in (select id from fixtures where lifecycle = 'published')
  );

-- FIXTURES остаются читаемыми (нужны расписание/таблица), НО счёт в самой
-- fixtures держим 0 до публикации; реальный счёт живёт в fixture_simulations.
