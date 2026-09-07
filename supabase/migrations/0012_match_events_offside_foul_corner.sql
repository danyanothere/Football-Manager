-- =====================================================================
--  Новые типы событий матча: офсайд, фол, угловой.
--  Расширяем ENUM event_type (обратно-совместимо, безопасно повторно).
--  ВАЖНО: ADD VALUE IF NOT EXISTS требует PostgreSQL 12+ (Supabase — ок).
-- =====================================================================

alter type event_type add value if not exists 'offside';
alter type event_type add value if not exists 'foul';
alter type event_type add value if not exists 'corner';
