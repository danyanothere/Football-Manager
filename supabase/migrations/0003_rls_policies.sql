-- =====================================================================
--  Row Level Security (RLS) — политики доступа.
--  Правило: пользователь читает общее (лиги, схемы, чужие клубы для таблицы),
--  но МЕНЯЕТ только свой клуб и своих игроков.
--  Планировщик/симуляция работают под service_role и RLS обходят.
-- =====================================================================

-- Включаем RLS на всех таблицах
alter table profiles      enable row level security;
alter table clubs         enable row level security;
alter table players       enable row level security;
alter table tactics       enable row level security;
alter table lineup_slots  enable row level security;
alter table sub_rules     enable row level security;
alter table fixtures      enable row level security;
alter table match_events  enable row level security;
alter table season_clubs  enable row level security;

-- Справочники и лиги читаемы всем авторизованным (пишет только сервер)
alter table formations enable row level security;
alter table leagues    enable row level security;
alter table seasons    enable row level security;

-- ---- PROFILES ----
create policy "profiles read all" on profiles
  for select using (true);
create policy "profiles update own" on profiles
  for update using (auth.uid() = id);
create policy "profiles insert own" on profiles
  for insert with check (auth.uid() = id);

-- ---- CLUBS ---- (читать можно все — для таблицы/соперников; менять свой)
create policy "clubs read all" on clubs
  for select using (true);
create policy "clubs insert own" on clubs
  for insert with check (auth.uid() = owner_id);
create policy "clubs update own" on clubs
  for update using (auth.uid() = owner_id);

-- helper: принадлежит ли клуб текущему пользователю
-- (используем подзапрос в политиках ниже)

-- ---- PLAYERS ----
create policy "players read all" on players
  for select using (true);
create policy "players write own club" on players
  for all using (
    club_id in (select id from clubs where owner_id = auth.uid())
  ) with check (
    club_id in (select id from clubs where owner_id = auth.uid())
  );

-- ---- TACTICS ----
create policy "tactics read all" on tactics
  for select using (true);
create policy "tactics write own" on tactics
  for all using (
    club_id in (select id from clubs where owner_id = auth.uid())
  ) with check (
    club_id in (select id from clubs where owner_id = auth.uid())
  );

-- ---- LINEUP_SLOTS ----
create policy "lineup read all" on lineup_slots
  for select using (true);
create policy "lineup write own" on lineup_slots
  for all using (
    club_id in (select id from clubs where owner_id = auth.uid())
  ) with check (
    club_id in (select id from clubs where owner_id = auth.uid())
  );

-- ---- SUB_RULES ----
create policy "subrules read own" on sub_rules
  for select using (
    club_id in (select id from clubs where owner_id = auth.uid())
  );
create policy "subrules write own" on sub_rules
  for all using (
    club_id in (select id from clubs where owner_id = auth.uid())
  ) with check (
    club_id in (select id from clubs where owner_id = auth.uid())
  );

-- ---- FIXTURES / EVENTS / STANDINGS / формации / лиги — только чтение клиентом ----
create policy "fixtures read all" on fixtures for select using (true);
create policy "events read all" on match_events for select using (true);
create policy "standings read all" on season_clubs for select using (true);
create policy "formations read all" on formations for select using (true);
create policy "leagues read all" on leagues for select using (true);
create policy "seasons read all" on seasons for select using (true);
