-- =====================================================================
--  Состояние игрока: fitness / form / травма (в матчах) / лимит тренировок.
--  Безопасно для повторного запуска.
-- =====================================================================

alter table players add column if not exists fitness int not null default 100 check (fitness between 0 and 100);
alter table players add column if not exists form numeric not null default 6.5 check (form between 1 and 10);
alter table players add column if not exists injury_matches_remaining int not null default 0;
alter table players add column if not exists last_trained_round int not null default 0;

-- Новое условие автозамены — по усталости
alter type trigger_condition add value if not exists 'fitness_below';
