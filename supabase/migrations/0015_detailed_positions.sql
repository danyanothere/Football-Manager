-- =====================================================================
--  Детальные футбольные позиции игроков.
--  primary_position: GK, LB, CB, RB, LWB, RWB, CDM, CM, CAM, LM, RM, LW, RW, CF, ST
--  Бэкфилл ДЕТЕРМИНИРОВАННЫЙ из preferred_slot (не рандом), значения постоянны.
--  Broad `position` (GK/DEF/MID/FWD) НЕ трогаем — движок продолжает работать.
--  Обратно-совместимо; безопасно повторно.
-- =====================================================================

alter table players add column if not exists primary_position text;
alter table players add column if not exists secondary_positions text[] not null default '{}';

-- Из preferred_slot (slot_code): парные слоты сводим к натуральной роли.
update players set primary_position = case preferred_slot
  when 'LCB' then 'CB'  when 'RCB' then 'CB'
  when 'LCM' then 'CM'  when 'RCM' then 'CM'
  when 'LST' then 'ST'  when 'RST' then 'ST'
  else preferred_slot::text
end
where primary_position is null;

-- Fallback (если preferred_slot вдруг пуст) — по broad position.
update players set primary_position = case position
  when 'GK' then 'GK' when 'DEF' then 'CB' when 'MID' then 'CM' when 'FWD' then 'ST' else 'CM'
end
where primary_position is null;

create index if not exists idx_players_primary_pos on players(primary_position);
