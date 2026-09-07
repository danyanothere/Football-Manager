-- =====================================================================
--  Товарищеские вызовы человек-против-человека. Используют ТОТ ЖЕ
--  match pipeline (submissions → simulate → publish), не отдельный движок.
--  Обратно-совместимо; безопасно повторно.
-- =====================================================================

create table if not exists match_challenges (
  id                uuid primary key default gen_random_uuid(),
  sender_club_id    uuid not null references clubs(id) on delete cascade,
  recipient_club_id uuid not null references clubs(id) on delete cascade,
  status            text not null default 'PENDING', -- PENDING | ACCEPTED | DECLINED | EXPIRED
  fixture_id        uuid references fixtures(id) on delete set null,
  created_at        timestamptz not null default now(),
  expires_at        timestamptz
);
create index if not exists idx_challenges_recipient on match_challenges(recipient_club_id, status);
create index if not exists idx_challenges_sender on match_challenges(sender_club_id, status);

alter table match_challenges enable row level security;

-- Видит только участник (отправитель или получатель). Пишет сервер (service_role).
drop policy if exists "challenges read own" on match_challenges;
create policy "challenges read own" on match_challenges
  for select using (
    sender_club_id in (select id from clubs where owner_id = auth.uid())
    or recipient_club_id in (select id from clubs where owner_id = auth.uid())
  );
