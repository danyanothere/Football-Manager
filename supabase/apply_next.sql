-- =====================================================================
--  ПРИМЕНИ ЭТОТ ФАЙЛ ЦЕЛИКОМ в Supabase SQL Editor.
--  Безопасен для повторного запуска (idempotent).
--  Содержит: статистику игроков (0004) + клубы-боты (0005).
-- =====================================================================

-- ---- 0004: player_stats ----
create table if not exists player_stats (
  player_id     uuid primary key references players(id) on delete cascade,
  appearances   int not null default 0,
  minutes       int not null default 0,
  goals         int not null default 0,
  assists       int not null default 0,
  yellow_cards  int not null default 0,
  red_cards     int not null default 0,
  clean_sheets  int not null default 0,
  rating_sum    numeric not null default 0,
  rating_count  int not null default 0,
  updated_at    timestamptz not null default now()
);

alter table player_stats enable row level security;

drop policy if exists "player_stats read all" on player_stats;
create policy "player_stats read all" on player_stats
  for select using (true);

drop policy if exists "player_stats write own" on player_stats;
create policy "player_stats write own" on player_stats
  for all using (
    player_id in (
      select p.id from players p join clubs c on c.id = p.club_id
      where c.owner_id = auth.uid()
    )
  ) with check (
    player_id in (
      select p.id from players p join clubs c on c.id = p.club_id
      where c.owner_id = auth.uid()
    )
  );

-- ---- 0005: клубы-боты ----
alter table clubs alter column owner_id drop not null;
alter table clubs add column if not exists is_bot boolean not null default false;
