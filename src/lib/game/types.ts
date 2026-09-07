// Общие типы игры (совпадают с ENUM в базе).

export type PositionType = 'GK' | 'DEF' | 'MID' | 'FWD';

export type SlotCode =
  | 'GK'
  | 'LB' | 'LCB' | 'CB' | 'RCB' | 'RB'
  | 'LWB' | 'RWB'
  | 'CDM' | 'LCM' | 'CM' | 'RCM' | 'CAM'
  | 'LM' | 'RM' | 'LW' | 'RW'
  | 'LST' | 'ST' | 'RST' | 'CF';

export type TacticStyle =
  | 'possession' | 'quick_attack' | 'long_ball' | 'high_press' | 'park_the_bus';

export type Player = {
  id: string;
  club_id: string | null;
  first_name: string;
  last_name: string;
  age: number;
  position: PositionType;            // широкая группа (для движка/OVR)
  primary_position?: string;         // детальная позиция (CB/LB/CDM/…)
  secondary_positions?: string[];
  preferred_slot: SlotCode;
  pace: number; shooting: number; passing: number; dribbling: number;
  defending: number; physical: number; goalkeeping: number;
  stamina: number; morale: number;
  fitness?: number; form?: number;
  is_injured: boolean;
  injury_matches_remaining?: number;
  market_value: number;
};

// Средний рейтинг игрока (OVR) — взвешенно по позиции
export function overall(p: Player): number {
  switch (p.position) {
    case 'GK':
      return Math.round(p.goalkeeping * 0.7 + p.physical * 0.2 + p.passing * 0.1);
    case 'DEF':
      return Math.round(p.defending * 0.5 + p.physical * 0.25 + p.pace * 0.15 + p.passing * 0.1);
    case 'MID':
      return Math.round(p.passing * 0.35 + p.dribbling * 0.25 + p.defending * 0.2 + p.physical * 0.2);
    case 'FWD':
      return Math.round(p.shooting * 0.4 + p.pace * 0.25 + p.dribbling * 0.25 + p.physical * 0.1);
  }
}
