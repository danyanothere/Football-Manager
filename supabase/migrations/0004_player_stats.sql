-- =====================================================================
--  Статистика игрока (накопительная за карьеру в клубе).
--  Движок матча будет обновлять эти цифры после каждого матча.
--  Средний рейтинг = rating_sum / nullif(rating_count,0).
-- =====================================================================

create table if not exists player_stats (
  player_id     uuid primary key references players(id) on delete cascade,
  appearances   int not null default 0,   -- сыгранные матчи
  minutes       int not null default 0,   -- сыгранные минуты
  goals         int not null default 0,
  assists       int not null default 0,
  yellow_cards  int not null default 0,
  red_cards     int not null default 0,
  clean_sheets  int not null default 0,   -- сухие матчи (врат/защ)
  rating_sum    numeric not null default 0, -- сумма оценок за матчи
  rating_count  int not null default 0,   -- сколько оценок (для среднего)
  updated_at    timestamptz not null default now()
);

alter table player_stats enable row level security;

-- Читать статы можно всем (профили соперников тоже смотрим)
create policy "player_stats read all" on player_stats
  for select using (true);

-- Менять — только для игроков своего клуба
create policy "player_stats write own" on player_stats
  for all using (
    player_id in (
      select p.id from players p
      join clubs c on c.id = p.club_id
      where c.owner_id = auth.uid()
    )
  ) with check (
    player_id in (
      select p.id from players p
      join clubs c on c.id = p.club_id
      where c.owner_id = auth.uid()
    )
  );
