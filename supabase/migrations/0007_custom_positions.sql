-- Своя расстановка игроков на поле (перетаскивание на тактике).
-- Ключ — код слота, значение — {x,y} в долях поля 0..1.
alter table tactics add column if not exists custom_positions jsonb not null default '{}'::jsonb;
