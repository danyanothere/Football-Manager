// =====================================================================
//  ЭКОНОМИКА ИГРЫ — все ключевые значения в одном месте.
//  Меняй здесь, чтобы быстро балансировать игру.
// =====================================================================

export const STARTING_BUDGET = 5_000_000;

// Стартовый состав: 20 игроков, скромный уровень (без элиты за сотни млн)
export const STARTER_SQUAD_SIZE = 20;
export const STARTER_PLAN: { pos: 'GK' | 'DEF' | 'MID' | 'FWD'; quality: number; filler: number }[] = [
  { pos: 'GK', quality: 1, filler: 1 }, // 2
  { pos: 'DEF', quality: 2, filler: 5 }, // 7
  { pos: 'MID', quality: 2, filler: 4 }, // 6
  { pos: 'FWD', quality: 2, filler: 3 }, // 5
];
// Диапазоны стоимости для стартовых игроков (в пределах экономики)
export const STARTER_QUALITY_RANGE: [number, number] = [1_200_000, 4_500_000]; // ~OVR 65-70
export const STARTER_FILLER_RANGE: [number, number] = [250_000, 1_200_000];    // ~OVR 55-64

// Награды за матч
export const MATCH_WIN_REWARD = 250_000;
export const MATCH_DRAW_REWARD = 120_000;
export const MATCH_LOSS_REWARD = 60_000;

// Спонсор при старте нового сезона
export const SEASON_SPONSOR_REWARD = 1_500_000;

// Призовые за место в сезоне (индекс = место-1); дальше — participation
export const SEASON_PRIZE_REWARDS = [8_000_000, 5_000_000, 3_000_000, 1_500_000, 1_000_000];
export const SEASON_PARTICIPATION_REWARD = 500_000;

export function seasonPrize(position: number): number {
  return SEASON_PRIZE_REWARDS[position - 1] ?? SEASON_PARTICIPATION_REWARD;
}

// Типы финансовых операций
export type TxType =
  | 'STARTING_BUDGET' | 'TRANSFER_BUY' | 'TRANSFER_SELL' | 'MATCH_REWARD'
  | 'SEASON_REWARD' | 'SPONSOR' | 'TRAINING' | 'ADMIN_ADJUSTMENT'
  | 'MATCH_INCOME' | 'WAGES';

// =====================================================================
//  ЦЕНА ИГРОКА — по OVR и возрасту. Доступный сегмент + дорогие звёзды.
// =====================================================================
const BRACKETS: { min: number; max: number; lo: number; hi: number }[] = [
  { min: 0,  max: 49, lo: 80_000,     hi: 300_000 },
  { min: 50, max: 59, lo: 250_000,    hi: 1_200_000 },
  { min: 60, max: 64, lo: 700_000,    hi: 2_500_000 },
  { min: 65, max: 69, lo: 2_000_000,  hi: 6_000_000 },
  { min: 70, max: 74, lo: 5_000_000,  hi: 18_000_000 },
  { min: 75, max: 79, lo: 15_000_000, hi: 40_000_000 },
  { min: 80, max: 84, lo: 40_000_000, hi: 90_000_000 },
  { min: 85, max: 99, lo: 80_000_000, hi: 210_000_000 },
];

function ageMultiplier(age: number): number {
  if (age <= 21) return 1.35;
  if (age <= 24) return 1.2;
  if (age <= 29) return 1.0;
  if (age <= 31) return 0.82;
  if (age <= 33) return 0.6;
  return 0.42;
}

// Детерминированная цена (без случайности — можно пересчитывать)
export function playerPrice(ovr: number, age: number): number {
  const b = BRACKETS.find((x) => ovr >= x.min && ovr <= x.max) ?? BRACKETS[BRACKETS.length - 1];
  const span = b.max - b.min || 1;
  const t = Math.min(1, Math.max(0, (ovr - b.min) / span)); // 0..1 внутри бракета
  const base = b.lo + (b.hi - b.lo) * (t * t); // квадратично — верх бракета дороже
  const price = base * ageMultiplier(age);
  // округляем до 10k
  return Math.max(50_000, Math.round(price / 10_000) * 10_000);
}
