-- =====================================================================
--  MATCH SESSIONS — authoritative состояние incremental live-движка.
--  engine_state (jsonb) пишет ТОЛЬКО сервер (service_role). Клиент читает
--  своё для realtime. Побочки (таблица/финансы/состояние) — только finalize.
-- =====================================================================
create table if not exists match_sessions (
  fixture_id        uuid primary key references fixtures(id) on delete cascade,
  status            text not null default 'LIVE',   -- LIVE | FINALIZING | COMPLETED
  minute            int  not null default 0,
  period            text not null default 'FIRST',
  engine_state      jsonb not null,
  engine_version    int  not null default 1,
  processing_token  text,                            -- атомарный lock advance
  processing_until  timestamptz,
  started_at        timestamptz not null default now(),
  last_advanced_at  timestamptz not null default now(),
  finalized_at      timestamptz,
  updated_at        timestamptz not null default now()
);

alter table match_sessions enable row level security;
-- Участник матча может ЧИТАТЬ сессию (для realtime); запись — только сервер.
drop policy if exists "sessions read participant" on match_sessions;
create policy "sessions read participant" on match_sessions
  for select using (
    fixture_id in (
      select id from fixtures
      where home_club_id in (select id from clubs where owner_id = auth.uid())
         or away_club_id in (select id from clubs where owner_id = auth.uid())
    )
  );
