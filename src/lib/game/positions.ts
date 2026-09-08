// Код слота схемы -> натуральная группа позиции (для проверки «не на своём месте»).
import type { PositionType } from './types';

export const SLOT_TO_POS: Record<string, PositionType> = {
  GK: 'GK', LB: 'DEF', LCB: 'DEF', CB: 'DEF', RCB: 'DEF', RB: 'DEF', LWB: 'DEF', RWB: 'DEF',
  CDM: 'MID', LCM: 'MID', CM: 'MID', RCM: 'MID', CAM: 'MID', LM: 'MID', RM: 'MID',
  LW: 'FWD', RW: 'FWD', LST: 'FWD', ST: 'FWD', RST: 'FWD', CF: 'FWD',
};

// Валидные коды enum slot_code (для страховки при сохранении)
export const VALID_SLOTS = new Set(Object.keys(SLOT_TO_POS));
// Привести код слота к валидному enum (на случай «чужих» схем): по группе.
export function coerceSlot(slot: string, group: PositionType): string {
  if (VALID_SLOTS.has(slot)) return slot;
  return group === 'GK' ? 'GK' : group === 'DEF' ? 'CB' : group === 'FWD' ? 'ST' : 'CM';
}

// Игрок не на своей позиции? (вратарь на GK и наоборот считаем корректным исключением)
export function isOutOfPosition(slot: string | null, natural: PositionType): boolean {
  if (!slot) return false;
  const need = SLOT_TO_POS[slot];
  if (!need) return false;
  if (need === 'GK' || natural === 'GK') return need !== natural;
  return need !== natural;
}

// ---------------------------------------------------------------------
//  ДЕТАЛЬНЫЕ ПОЗИЦИИ
// ---------------------------------------------------------------------
export type DetailedPosition =
  | 'GK' | 'LB' | 'CB' | 'RB' | 'LWB' | 'RWB'
  | 'CDM' | 'CM' | 'CAM' | 'LM' | 'RM' | 'LW' | 'RW' | 'CF' | 'ST';

export const DETAILED_POSITIONS: DetailedPosition[] = [
  'GK', 'LB', 'CB', 'RB', 'LWB', 'RWB', 'CDM', 'CM', 'CAM', 'LM', 'RM', 'LW', 'RW', 'CF', 'ST',
];

// Группировка для выпадающих списков (рынок и т.п.)
export const POSITION_GROUPS: { label: string; group: PositionType; positions: DetailedPosition[] }[] = [
  { label: 'Вратари', group: 'GK', positions: ['GK'] },
  { label: 'Защита', group: 'DEF', positions: ['LB', 'CB', 'RB', 'LWB', 'RWB'] },
  { label: 'Полузащита', group: 'MID', positions: ['CDM', 'CM', 'CAM', 'LM', 'RM'] },
  { label: 'Атака', group: 'FWD', positions: ['LW', 'RW', 'CF', 'ST'] },
];

// Детальная позиция -> широкая группа (для legacy-движка/цветов)
export function positionGroup(pos: string): PositionType {
  if (pos === 'GK') return 'GK';
  if (['LB', 'CB', 'RB', 'LWB', 'RWB'].includes(pos)) return 'DEF';
  if (['CDM', 'CM', 'CAM', 'LM', 'RM'].includes(pos)) return 'MID';
  if (['LW', 'RW', 'CF', 'ST'].includes(pos)) return 'FWD';
  // на случай, если пришла уже широкая группа
  return (['GK', 'DEF', 'MID', 'FWD'].includes(pos) ? pos : 'MID') as PositionType;
}

// Слот схемы -> натуральная детальная позиция (парные слоты сводим к роли)
export function slotNatural(slot: string): DetailedPosition {
  const map: Record<string, DetailedPosition> = {
    GK: 'GK', LB: 'LB', RB: 'RB', LWB: 'LWB', RWB: 'RWB',
    LCB: 'CB', CB: 'CB', RCB: 'CB', CDM: 'CDM', LCM: 'CM', CM: 'CM', RCM: 'CM', CAM: 'CAM',
    LM: 'LM', RM: 'RM', LW: 'LW', RW: 'RW', LST: 'ST', ST: 'ST', RST: 'ST', CF: 'CF',
  };
  return map[slot] ?? 'CM';
}

// Совместимость: хорошие/приемлемые соседние позиции для каждой натуральной.
const COMPAT: Record<DetailedPosition, { good: DetailedPosition[]; ok: DetailedPosition[] }> = {
  GK: { good: [], ok: [] },
  LB: { good: ['LWB'], ok: ['CB', 'LM'] },
  RB: { good: ['RWB'], ok: ['CB', 'RM'] },
  LWB: { good: ['LB'], ok: ['LM', 'LW'] },
  RWB: { good: ['RB'], ok: ['RM', 'RW'] },
  CB: { good: [], ok: ['CDM', 'LB', 'RB'] },
  CDM: { good: ['CM'], ok: ['CB', 'CAM'] },
  CM: { good: ['CDM', 'CAM'], ok: ['LM', 'RM'] },
  CAM: { good: ['CM'], ok: ['LW', 'RW', 'CF'] },
  LM: { good: ['LW'], ok: ['CM', 'LWB', 'LB'] },
  RM: { good: ['RW'], ok: ['CM', 'RWB', 'RB'] },
  LW: { good: ['LM'], ok: ['CAM', 'ST', 'CF'] },
  RW: { good: ['RM'], ok: ['CAM', 'ST', 'CF'] },
  ST: { good: ['CF'], ok: ['LW', 'RW', 'CAM'] },
  CF: { good: ['ST'], ok: ['CAM', 'LW', 'RW'] },
};

export type CompatTier = 'best' | 'good' | 'ok' | 'bad' | 'invalid';

// Совместимость игрока (его primary detailed pos) со слотом схемы.
// factor — множитель эффективности (для UI/движка).
export function slotCompatibility(slot: string, primary: string): { tier: CompatTier; factor: number } {
  const nat = slotNatural(slot);
  const p = primary as DetailedPosition;
  // Вратарь вне ворот или полевой в воротах — грубая ошибка
  if ((nat === 'GK') !== (p === 'GK')) return { tier: 'invalid', factor: 0.5 };
  if (nat === 'GK' && p === 'GK') return { tier: 'best', factor: 1 };
  if (nat === p) return { tier: 'best', factor: 1 };
  if (COMPAT[nat].good.includes(p)) return { tier: 'good', factor: 0.97 };
  if (COMPAT[nat].ok.includes(p)) return { tier: 'ok', factor: 0.9 };
  if (positionGroup(nat) === positionGroup(p)) return { tier: 'bad', factor: 0.85 };
  return { tier: 'bad', factor: 0.75 };
}
