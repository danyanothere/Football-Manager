// Генератор стартового состава для нового клуба.
// Имена выдуманные/нейтральные — без лицензионных проблем.

import type { PositionType, SlotCode } from './types';

const FIRST = [
  'Alex', 'Marco', 'Luka', 'Diego', 'Ivan', 'Omar', 'Yuki', 'Pavel', 'Kwame',
  'Mateo', 'Nikola', 'Sami', 'Andre', 'Bruno', 'Carlos', 'Dmitri', 'Elias',
  'Felix', 'Goran', 'Hugo', 'Igor', 'Jonas', 'Karim', 'Leon', 'Milan',
];
const LAST = [
  'Kovac', 'Silva', 'Petrov', 'Moreno', 'Novak', 'Haddad', 'Tanaka', 'Sokolov',
  'Mensah', 'Rossi', 'Jovic', 'Aziz', 'Costa', 'Vidal', 'Marin', 'Sorin',
  'Balde', 'Fisher', 'Grozny', 'Halic', 'Ilic', 'Janko', 'Keller', 'Lima',
];

// Сколько игроков каждой роли в стартовом составе (18 всего = 11 основа + 7 запас)
const SQUAD_PLAN: { position: PositionType; slot: SlotCode; count: number }[] = [
  { position: 'GK', slot: 'GK', count: 2 },
  { position: 'DEF', slot: 'CB', count: 6 },
  { position: 'MID', slot: 'CM', count: 6 },
  { position: 'FWD', slot: 'ST', count: 4 },
];

function rnd(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

// Статы зависят от позиции: у защитника выше defending и т.д.
function statsFor(position: PositionType) {
  const base = () => rnd(45, 72);
  const hi = () => rnd(60, 82);
  switch (position) {
    case 'GK':
      return { pace: rnd(35, 55), shooting: rnd(15, 35), passing: base(), dribbling: rnd(25, 45), defending: rnd(30, 50), physical: hi(), goalkeeping: hi() };
    case 'DEF':
      return { pace: base(), shooting: rnd(25, 50), passing: base(), dribbling: rnd(40, 60), defending: hi(), physical: hi(), goalkeeping: rnd(5, 15) };
    case 'MID':
      return { pace: base(), shooting: base(), passing: hi(), dribbling: hi(), defending: base(), physical: base(), goalkeeping: rnd(5, 15) };
    case 'FWD':
      return { pace: hi(), shooting: hi(), passing: base(), dribbling: hi(), defending: rnd(25, 45), physical: base(), goalkeeping: rnd(5, 15) };
  }
}

export type GeneratedPlayer = {
  first_name: string;
  last_name: string;
  age: number;
  position: PositionType;
  preferred_slot: SlotCode;
  pace: number; shooting: number; passing: number; dribbling: number;
  defending: number; physical: number; goalkeeping: number;
  market_value: number;
};

// Грубая оценка стоимости от суммы ключевых статов и возраста
function valueOf(p: Omit<GeneratedPlayer, 'market_value'>): number {
  const key = (p.pace + p.shooting + p.passing + p.dribbling + p.defending + p.physical + p.goalkeeping) / 7;
  const youth = p.age <= 23 ? 1.4 : p.age >= 32 ? 0.7 : 1;
  return Math.round(key * key * 120 * youth);
}

// Один случайный свободный агент (для трансферного рынка)
export function generateFreeAgent(): GeneratedPlayer {
  const positions: PositionType[] = ['GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD'];
  const position = pick(positions);
  const slotByPos: Record<PositionType, SlotCode> = { GK: 'GK', DEF: 'CB', MID: 'CM', FWD: 'ST' };
  const s = statsFor(position);
  const partial = {
    first_name: pick(FIRST), last_name: pick(LAST),
    age: rnd(17, 34), position, preferred_slot: slotByPos[position], ...s,
  };
  return { ...partial, market_value: valueOf(partial) };
}

export function generateFreeAgents(count: number): GeneratedPlayer[] {
  return Array.from({ length: count }, () => generateFreeAgent());
}

export function generateSquad(): GeneratedPlayer[] {
  const players: GeneratedPlayer[] = [];
  for (const line of SQUAD_PLAN) {
    for (let i = 0; i < line.count; i++) {
      const s = statsFor(line.position);
      const partial = {
        first_name: pick(FIRST),
        last_name: pick(LAST),
        age: rnd(18, 33),
        position: line.position,
        preferred_slot: line.slot,
        ...s,
      };
      players.push({ ...partial, market_value: valueOf(partial) });
    }
  }
  return players;
}
