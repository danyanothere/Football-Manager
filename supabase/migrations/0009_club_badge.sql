-- Идентичность эмблемы клуба: форма и внутренний стиль. Idempotent.
alter table clubs add column if not exists badge_shape text not null default 'shield';
alter table clubs add column if not exists badge_style text not null default 'split';
