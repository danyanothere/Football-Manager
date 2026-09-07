// Код слота схемы -> натуральная группа позиции (для проверки «не на своём месте»).
import type { PositionType } from './types';

export const SLOT_TO_POS: Record<string, PositionType> = {
  GK: 'GK', LB: 'DEF', LCB: 'DEF', CB: 'DEF', RCB: 'DEF', RB: 'DEF', LWB: 'DEF', RWB: 'DEF',
  CDM: 'MID', LCM: 'MID', CM: 'MID', RCM: 'MID', CAM: 'MID', LM: 'MID', RM: 'MID',
  LW: 'FWD', RW: 'FWD', LST: 'FWD', ST: 'FWD', RST: 'FWD', CF: 'FWD',
};

// Игрок не на своей позиции? (вратарь на GK и наоборот считаем корректным исключением)
export function isOutOfPosition(slot: string | null, natural: PositionType): boolean {
  if (!slot) return false;
  const need = SLOT_TO_POS[slot];
  if (!need) return false;
  if (need === 'GK' || natural === 'GK') return need !== natural;
  return need !== natural;
}
