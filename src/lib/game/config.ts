// =====================================================================
//  GAMEPLAY CONFIG — состояние игроков, тактика, награды.
//  Меняй здесь, чтобы быстро балансировать глубину игры.
// =====================================================================

// ---- Состояние игрока (стартовые дефолты) ----
export const FITNESS_START = 100;
export const MORALE_START = 75;
export const FORM_START = 6.5;

// ---- Fitness (усталость) ----
export const FITNESS_MATCH_LOSS_BASE = 16;   // за полный матч (умножается на факторы)
export const FITNESS_RECOVERY = 12;          // восстановление к следующему матчу клуба
export const FITNESS_TRAINING_COST = 8;      // тренировка забирает fitness
export const FITNESS_TRAIN_MIN = 35;         // ниже — тренировать нельзя
export const FITNESS_SUB_THRESHOLD = 55;     // порог для авто-замены по усталости

// ---- Morale (настрой) ----
export const MORALE_WIN = 8;
export const MORALE_DRAW = 0;
export const MORALE_LOSS = -8;
export const MORALE_GOAL_BONUS = 3;
export const MORALE_RED_PENALTY = -6;

// ---- Form (форма 1..10, скользящая) ----
export const FORM_WEIGHT_NEW = 0.4; // вес свежего матча

// ---- Травмы (в матчах восстановления) ----
export const INJURY_MINOR: [number, number] = [1, 1];
export const INJURY_MEDIUM: [number, number] = [2, 3];
export const INJURY_SERIOUS: [number, number] = [4, 7];

// ---- Матч ----
export const HOME_ADVANTAGE = 0.03;   // +3% атаке хозяев
export const MAX_SUBSTITUTIONS = 5;

// ---- Тренировка ----
export const TRAINING_LIMIT_PER_ROUND = 1; // 1 тренировка игрока за раунд (между матчами)

// ---- Награды / финансы лиги ----
export const FRIENDLY_REWARD = 0;          // товарищеские не приносят денег
export const LEAGUE_HOME_INCOME = 350_000; // доход с домашнего матча лиги
export const LEAGUE_WAGE_PER_ROUND = 200_000; // зарплатный фонд за тур (расход)

// ---- Multiplayer matchday (server-authoritative) ----
// Сколько живой менеджер имеет времени подтвердить состав до fallback.
export const MATCHDAY_READY_WINDOW_HOURS = 24;
// Сколько ждём просмотра матча участниками до принудительной публикации.
export const PUBLISH_WINDOW_HOURS = 24;
// Товарищеские: мягче по нагрузке (0 = совсем без усталости/травм).
export const FRIENDLY_FITNESS_MULTIPLIER = 0.5;
export const FRIENDLY_INJURY_MULTIPLIER = 0;

// =====================================================================
//  МОДИФИКАТОРЫ ЭФФЕКТИВНОСТИ (не меняют stored OVR — только в симуляции)
// =====================================================================
export function fitnessModifier(fitness: number): number {
  if (fitness >= 90) return 1.0;
  if (fitness >= 70) return 0.97;
  if (fitness >= 50) return 0.9;
  if (fitness >= 30) return 0.8;
  return 0.72;
}
export function moraleModifier(morale: number): number {
  return 1 + Math.max(-0.04, Math.min(0.04, (morale - 75) / 25 * 0.04));
}
export function formModifier(form: number): number {
  return 1 + Math.max(-0.035, Math.min(0.035, (form - 6.5) / 3.5 * 0.035));
}

// Совместимость позиции (игрок не на своём месте) — только модификатор симуляции
const POS_COMPAT: Record<string, Record<string, number>> = {
  GK:  { GK: 1.0, DEF: 0.5,  MID: 0.45, FWD: 0.45 },
  DEF: { GK: 0.4, DEF: 1.0,  MID: 0.9,  FWD: 0.85 },
  MID: { GK: 0.4, DEF: 0.9,  MID: 1.0,  FWD: 0.9 },
  FWD: { GK: 0.4, DEF: 0.82, MID: 0.9,  FWD: 1.0 },
};
export function positionModifier(natural: string, slotPos: string): number {
  return POS_COMPAT[natural]?.[slotPos] ?? 0.85;
}

// Итоговый множитель эффективности игрока
export function effectiveMultiplier(opts: { fitness: number; morale: number; form: number; natural: string; slotPos: string }): number {
  return fitnessModifier(opts.fitness) * moraleModifier(opts.morale) * formModifier(opts.form) * positionModifier(opts.natural, opts.slotPos);
}

// Длительность травмы (взвешенно): чаще лёгкие
export function rollInjuryDuration(rnd: () => number): number {
  const r = rnd();
  const pick = ([a, b]: [number, number]) => a + Math.floor(rnd() * (b - a + 1));
  if (r < 0.6) return pick(INJURY_MINOR);
  if (r < 0.9) return pick(INJURY_MEDIUM);
  return pick(INJURY_SERIOUS);
}
