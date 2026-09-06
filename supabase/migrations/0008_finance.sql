-- =====================================================================
--  Финансы: история операций + флаг администратора.
--  Безопасно для повторного запуска.
-- =====================================================================

create table if not exists transactions (
  id          uuid primary key default gen_random_uuid(),
  club_id     uuid references clubs(id) on delete cascade,
  type        text not null,
  amount      bigint not null,        -- + доход, - расход
  description text,
  created_at  timestamptz not null default now()
);
create index if not exists idx_tx_club on transactions(club_id, created_at desc);

alter table transactions enable row level security;
drop policy if exists "tx read own" on transactions;
create policy "tx read own" on transactions
  for select using (
    club_id in (select id from clubs where owner_id = auth.uid())
  );

-- Флаг администратора
alter table profiles add column if not exists is_admin boolean not null default false;
