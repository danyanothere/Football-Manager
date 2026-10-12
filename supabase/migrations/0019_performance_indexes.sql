-- =====================================================================
--  Индексы для частых запросов (аудит производительности).
--  Безопасно повторно (if not exists), данные не меняет.
-- =====================================================================

-- Рынок: свободные агенты (~18 тыс.) с сортировкой по цене.
-- Без индекса каждый заход на рынок сортировал всю таблицу трижды (≈0,7 с).
create index if not exists idx_players_free_value on players(market_value desc) where club_id is null;

-- Матчи клуба: календарь, список матчей, профиль клуба (фильтр home OR away).
create index if not exists idx_fixtures_home on fixtures(home_club_id);
create index if not exists idx_fixtures_away on fixtures(away_club_id);
create index if not exists idx_fixtures_season_round on fixtures(season_id, round);

-- Счётчик непрочитанных уведомлений — считается на КАЖДОЙ странице кабинета.
create index if not exists idx_notifications_unread on notifications(user_id) where read_at is null;

-- Текущий сезон ищется почти в каждом действии с матчами.
create index if not exists idx_seasons_current on seasons(is_current) where is_current;
