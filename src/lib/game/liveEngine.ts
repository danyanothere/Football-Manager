// =====================================================================
//  INCREMENTAL LIVE MATCH ENGINE — сериализуемое состояние + пошаговый ход.
//  Одна футбольная логика для LIVE (stepMatch по требованию) и INSTANT
//  (simulateToEnd). Прошлое неизменно; замены влияют только на будущее;
//  RNG детерминирован через rngCounter в state → reconnect продолжает ту же
//  последовательность, INSTANT совпадает с непрерывным LIVE.
// =====================================================================
import { MAX_SUBSTITUTIONS, FITNESS_SUB_THRESHOLD, HOME_ADVANTAGE } from './config';
import type { MatchEvent, TeamMatchStats, SubRule, EngineTeam, EnginePlayer } from './engine';
import type { TacticStyle } from './types';

const STYLE_MOD: Record<TacticStyle, { atk: number; def: number; ctrl: number }> = {
  possession: { atk: 1.0, def: 1.0, ctrl: 1.2 },
  quick_attack: { atk: 1.15, def: 0.95, ctrl: 0.9 },
  long_ball: { atk: 1.08, def: 0.98, ctrl: 0.8 },
  high_press: { atk: 1.1, def: 1.05, ctrl: 1.05 },
  park_the_bus: { atk: 0.8, def: 1.25, ctrl: 0.85 },
};

export type LivePlayer = {
  id: string; name: string; position: 'GK' | 'DEF' | 'MID' | 'FWD'; detail: string; slot: string | null;
  pace: number; shooting: number; passing: number; dribbling: number; defending: number; physical: number; goalkeeping: number;
  eff0: number;       // базовый множитель (fitness/morale/form/позиция на старте)
  stamina: number;    // живая выносливость 0..100
  started: boolean;   // был в стартовом составе (для отчёта: старт XI ≠ финальный XI)
  onField: boolean;
  yellow: number; red: boolean; injured: boolean;
  goals: number; assists: number; minutes: number; rating: number; startedMin: number;
};

export type SideState = {
  clubId: string; name: string; style: TacticStyle;
  defensiveLine: number; tempo: number; aggression: number;
  players: LivePlayer[];
  subsUsed: number; subRules: SubRule[];
  pendingSubs: { outId: string; inId: string }[];   // очередь ручных замен (применяются на ближайшей минуте)
  pendingSub?: { outId: string; inId: string } | null; // устаревшее поле: читается у старых сохранённых сессий
  stats: TeamMatchStats; possSum: number;
};

export type MatchEngineState = {
  fixtureId: string; seed: number; version: number;
  period: 'FIRST' | 'SECOND' | 'FULL';
  minute: number;             // последняя сыгранная минута (1..90)
  inStoppage: boolean; stoppageElapsed: number; stoppageTarget: number;
  rngCounter: number;
  rate: number;               // игровых минут в реальную секунду (скорость)
  carry: number;              // накопленная дробная часть шага (плавность/точность)
  paused: boolean;            // пауза (только Human-vs-Bot)
  home: SideState; away: SideState;
  scoreHome: number; scoreAway: number;
  possession: 'home' | 'away'; ballCarrierId: string | null;
  events: MatchEvent[];
};

// Сколько шагов (игровых минут) продвинуть за elapsed реальных секунд.
// Прогресс зависит ТОЛЬКО от серверного времени и скорости, НЕ от числа вызовов:
// после advance last_advanced_at обновляется → следующий одновременный вызов
// видит elapsed≈0 и добавляет 0 шагов. Значит N клиентов не ускоряют матч.
export function stepsForElapsed(elapsedSec: number, rate: number, carry: number): { steps: number; carry: number } {
  const total = Math.max(0, elapsedSec) * rate + carry;
  const steps = Math.max(0, Math.floor(total));
  return { steps: Math.min(steps, 200), carry: total - steps }; // 200 — потолок «догоняния» за один вызов
}

// ---- Детерминированный PRNG: чистая функция (seed, counter) ----
function rand(s: MatchEngineState): number {
  s.rngCounter = (s.rngCounter + 1) >>> 0;
  let t = (s.seed ^ Math.imul(s.rngCounter, 0x9e3779b9)) >>> 0;
  t = Math.imul(t ^ (t >>> 16), 0x21f0aaad);
  t = Math.imul(t ^ (t >>> 15), 0x735a2d97);
  return ((t ^ (t >>> 15)) >>> 0) / 4294967296;
}

// Влияние выносливости на эффективность (умеренное, база OVR не меняется)
function staminaFactor(st: number): number {
  if (st >= 90) return 1.0;
  if (st >= 70) return 0.98 + (st - 70) / 20 * 0.02;
  if (st >= 50) return 0.94 + (st - 50) / 20 * 0.04;
  if (st >= 30) return 0.88 + (st - 30) / 20 * 0.06;
  return 0.80 + st / 30 * 0.08;
}
const liveEff = (p: LivePlayer) => p.eff0 * staminaFactor(p.stamina);
const onField = (s: SideState) => s.players.filter((p) => p.onField && !p.red);
const benchOf = (s: SideState) => s.players.filter((p) => !p.onField && !p.injured);

function avg(n: number[]) { return n.length ? n.reduce((a, b) => a + b, 0) / n.length : 0; }
function structural(count: number, base: number, coef: number) { return 1 + Math.sign(count - base) * Math.sqrt(Math.abs(count - base)) * coef; }

function ratings(side: SideState) {
  const f = onField(side);
  const gk = f.find((p) => p.position === 'GK');
  const def = f.filter((p) => p.position === 'DEF'), mid = f.filter((p) => p.position === 'MID'), fwd = f.filter((p) => p.position === 'FWD');
  const m = STYLE_MOD[side.style]; const e = liveEff;
  const atkForm = structural(fwd.length, 2, 0.05), midForm = structural(mid.length, 4, 0.045), defForm = structural(def.length, 4, 0.05);
  const lineCtrl = 1 + (side.defensiveLine - 50) / 50 * 0.12, lineAtk = 1 + (side.defensiveLine - 50) / 50 * 0.06;
  const attack = (avg(fwd.map((p) => (p.shooting * 0.5 + p.pace * 0.25 + p.dribbling * 0.25) * e(p))) * 0.6 +
    avg(mid.map((p) => (p.passing * 0.6 + p.dribbling * 0.4) * e(p))) * 0.4) * m.atk * atkForm * lineAtk;
  const defense = (avg(def.map((p) => (p.defending * 0.6 + p.physical * 0.4) * e(p))) * 0.7 + (gk ? gk.goalkeeping * e(gk) : 40) * 0.3) * m.def * defForm;
  const control = avg(mid.map((p) => (p.passing * 0.6 + p.physical * 0.4) * e(p))) * m.ctrl * midForm * lineCtrl;
  const fwdPace = avg(fwd.map((p) => p.pace * e(p)));
  return { attack, defense, control, gk, fwdPace };
}

// ---- Создание состояния из EngineTeam ----
function toLive(p: EnginePlayer, started: boolean): LivePlayer {
  return {
    id: p.id, name: p.name, position: p.position, detail: p.slot ?? p.position, slot: p.slot ?? null,
    pace: p.pace, shooting: p.shooting, passing: p.passing, dribbling: p.dribbling, defending: p.defending, physical: p.physical, goalkeeping: p.goalkeeping,
    eff0: p.eff, stamina: p.fitness, started, onField: started, yellow: 0, red: false, injured: false,
    goals: 0, assists: 0, minutes: 0, rating: 6.0, startedMin: 0,
  };
}
function toSide(t: EngineTeam): SideState {
  return {
    clubId: t.clubId, name: t.name, style: t.style, defensiveLine: t.defensiveLine, tempo: t.tempo, aggression: t.aggression,
    players: [...t.starters.map((p) => toLive(p, true)), ...t.bench.map((p) => toLive(p, false))],
    subsUsed: 0, subRules: t.subRules, pendingSubs: [],
    stats: { possession: 0, shots: 0, onTarget: 0, corners: 0, fouls: 0, offsides: 0, yellow: 0, red: 0 }, possSum: 0,
  };
}

export function createMatchState(fixtureId: string, seed: number, home: EngineTeam, away: EngineTeam): MatchEngineState {
  const s: MatchEngineState = {
    fixtureId, seed, version: 1, period: 'FIRST', minute: 0,
    inStoppage: false, stoppageElapsed: 0, stoppageTarget: 0, rngCounter: 0,
    rate: 1.0, carry: 0, paused: false,
    home: toSide(home), away: toSide(away), scoreHome: 0, scoreAway: 0,
    possession: 'home', ballCarrierId: null, events: [],
  };
  s.events.push({ minute: 0, type: 'kickoff', text: `Стартовый свисток! ${home.name} — ${away.name}` });
  return s;
}

// ---- Команда менеджера: подготовить замену (применится на следующем шаге) ----
// Очередь замен стороны (с учётом старого одиночного поля из ранее сохранённых сессий).
export function pendingOf(side: SideState): { outId: string; inId: string }[] {
  return [...(side.pendingSubs ?? []), ...(side.pendingSub ? [side.pendingSub] : [])];
}

export function applyCommand(s: MatchEngineState, cmd: { type: 'SUBSTITUTE'; clubId: string; outId: string; inId: string }): { ok: boolean; error?: string } {
  if (s.period === 'FULL') return { ok: false, error: 'Матч завершён.' };
  const side = s.home.clubId === cmd.clubId ? s.home : s.away.clubId === cmd.clubId ? s.away : null;
  if (!side) return { ok: false, error: 'Клуб не участвует.' };
  const queue = pendingOf(side);
  if (side.subsUsed + queue.length >= MAX_SUBSTITUTIONS) return { ok: false, error: 'Лимит замен исчерпан.' };
  if (queue.some((q) => q.outId === cmd.outId)) return { ok: false, error: 'Этот игрок уже уходит на замену.' };
  if (queue.some((q) => q.inId === cmd.inId)) return { ok: false, error: 'Этот запасной уже выходит на замену.' };
  const out = side.players.find((p) => p.id === cmd.outId && p.onField && !p.red);
  const inn = side.players.find((p) => p.id === cmd.inId && !p.onField && !p.injured);
  if (!out) return { ok: false, error: 'Игрок не на поле.' };
  if (!inn) return { ok: false, error: 'Игрок недоступен на замену.' };
  if (cmd.outId === cmd.inId) return { ok: false, error: 'Нельзя заменить на самого себя.' };
  side.pendingSubs = [...queue, { outId: cmd.outId, inId: cmd.inId }];
  side.pendingSub = null;
  return { ok: true };
}

function doSub(s: MatchEngineState, side: SideState, outId: string, inId: string, minute: number, manual: boolean): boolean {
  if (side.subsUsed >= MAX_SUBSTITUTIONS) return false;
  const out = side.players.find((p) => p.id === outId && p.onField && !p.red);
  const inn = side.players.find((p) => p.id === inId && !p.onField && !p.injured);
  if (!out || !inn) return false;
  out.onField = false; inn.onField = true; inn.startedMin = minute; inn.slot = out.slot;
  side.subsUsed++;
  s.events.push({ minute, type: 'substitution', clubId: side.clubId, playerId: inn.id, detail: { out: out.id, in: inn.id, manual }, text: `${minute}' Замена (${side.name}): ${inn.name} вместо ${out.name}` });
  return true;
}

// Авто-замены по правилам (тот же лимит, тот же doSub)
function autoRules(s: MatchEngineState, side: SideState, minute: number, ctx: { injuredId?: string; redId?: string }) {
  if (side.subsUsed >= MAX_SUBSTITUTIONS) return;
  const rules = [...side.subRules].sort((a, b) => a.priority - b.priority);
  const score = side === s.home ? s.scoreHome - s.scoreAway : s.scoreAway - s.scoreHome;
  for (const r of rules) {
    let fire = false; let tired: LivePlayer | undefined;
    if (r.condition === 'injury' && ctx.injuredId) fire = true;
    else if (r.condition === 'red_card' && ctx.redId) fire = true;
    else if (r.condition === 'losing_after' && r.minute != null && minute >= r.minute && score < 0) fire = true;
    else if (r.condition === 'winning_after' && r.minute != null && minute >= r.minute && score > 0) fire = true;
    else if (r.condition === 'minute' && r.minute != null && minute >= r.minute) fire = true;
    else if (r.condition === 'fitness_below' && r.minute != null && minute >= r.minute) { tired = onField(side).find((p) => p.position !== 'GK' && p.stamina < FITNESS_SUB_THRESHOLD); if (tired) fire = true; }
    if (!fire) continue;
    let out: LivePlayer | undefined;
    if (r.out_player_id) out = side.players.find((p) => p.id === r.out_player_id && p.onField);
    else if (ctx.injuredId) out = side.players.find((p) => p.id === ctx.injuredId);
    else if (tired) out = tired;
    else if (r.out_position) out = onField(side).find((p) => p.position === r.out_position);
    if (!out) continue;
    let inn: LivePlayer | undefined;
    if (r.in_player_id) inn = side.players.find((p) => p.id === r.in_player_id && !p.onField && !p.injured);
    if (!inn) inn = benchOf(side).find((p) => p.position === out!.position) ?? benchOf(side)[0];
    if (!inn) continue;
    if (doSub(s, side, out.id, inn.id, minute, false)) return;
  }
}

// ---- Один шаг: одна игровая минута (обычная или компенсированная) ----
export function stepMatch(s: MatchEngineState): MatchEvent[] {
  if (s.period === 'FULL') return [];
  const before = s.events.length;
  const cap = s.period === 'FIRST' ? 45 : 90;

  // Отложенные ручные замены — применяем в начале минуты (ближайшая остановка)
  const applyMinute = s.inStoppage ? cap : s.minute + 1;
  for (const side of [s.home, s.away]) {
    for (const q of pendingOf(side)) doSub(s, side, q.outId, q.inId, applyMinute, true);
    side.pendingSubs = []; side.pendingSub = null;
  }

  let minute: number, stoppageIdx = 0;
  if (!s.inStoppage) {
    s.minute += 1; minute = s.minute;
  } else {
    s.stoppageElapsed += 1; minute = cap; stoppageIdx = s.stoppageElapsed;
  }

  simulateMinute(s, minute, stoppageIdx);

  // Переход к компенсированному времени / следующему периоду
  if (!s.inStoppage && s.minute >= cap) {
    s.inStoppage = true; s.stoppageElapsed = 0;
    s.stoppageTarget = computeStoppage(s, s.period === 'FIRST' ? 1 : 2);
    s.events.push({ minute: cap, type: 'stoppage', detail: { stoppage: s.stoppageTarget }, text: `${cap}' Арбитр добавил ${s.stoppageTarget} мин` });
  } else if (s.inStoppage && s.stoppageElapsed >= s.stoppageTarget) {
    s.inStoppage = false; s.stoppageElapsed = 0; s.stoppageTarget = 0;
    if (s.period === 'FIRST') {
      s.events.push({ minute: 45, type: 'halftime', text: `Перерыв. ${s.home.name} ${s.scoreHome}:${s.scoreAway} ${s.away.name}.` });
      s.period = 'SECOND'; s.possession = 'away';
    } else {
      s.period = 'FULL';
      finalizeRatings(s);
      s.events.push({ minute: 90, type: 'fulltime', text: `Финальный свисток! ${s.home.name} ${s.scoreHome}:${s.scoreAway} ${s.away.name}` });
    }
  }
  return s.events.slice(before);
}

function computeStoppage(s: MatchEngineState, half: 1 | 2): number {
  const lo = half === 1 ? 0 : 45, hi = half === 1 ? 45 : 90;
  const ev = s.events.filter((e) => e.minute > lo && e.minute <= hi);
  const inj = ev.filter((e) => e.type === 'injury').length;
  const subs = ev.filter((e) => e.type === 'substitution').length;
  const goals = ev.filter((e) => e.type === 'goal').length;
  const cards = ev.filter((e) => e.type === 'yellow_card' || e.type === 'red_card').length;
  const base = 1 + Math.floor(rand(s) * 2); // 1..2
  const n = Math.round(base + inj + subs * 0.4 + goals * 0.3 + cards * 0.2);
  return Math.max(1, Math.min(half === 1 ? 5 : 7, n));
}

function pickAttacker(side: SideState, s: MatchEngineState): LivePlayer | undefined {
  const cand = onField(side).filter((p) => p.position !== 'GK');
  if (!cand.length) return undefined;
  const weights = cand.map((p) => (p.position === 'FWD' ? 3 : p.position === 'MID' ? 2 : 1) * liveEff(p));
  let r = rand(s) * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < cand.length; i++) { r -= weights[i]; if (r <= 0) return cand[i]; }
  return cand[0];
}

function simulateMinute(s: MatchEngineState, minute: number, stoppageIdx: number) {
  const det = stoppageIdx ? { stoppage: stoppageIdx } : {};
  const sides = ['home', 'away'] as const;

  // Усталость on-field игроков
  for (const key of sides) {
    const side = s[key];
    for (const p of onField(side)) {
      p.minutes += 1;
      const intensity = 0.8 + side.tempo / 100 * 0.35 + side.aggression / 100 * 0.2;
      const roleMul = p.position === 'FWD' ? 1.15 : p.position === 'MID' ? 1.05 : p.position === 'GK' ? 0.4 : 0.9;
      const resist = 1 - (p.physical - 50) / 220;
      p.stamina = Math.max(0, p.stamina - 0.16 * intensity * roleMul * resist);
    }
  }

  for (const side of sides) {
    const opp = side === 'home' ? 'away' : 'home';
    const me = ratings(s[side]), them = ratings(s[opp]);
    const menDiff = onField(s[side]).length - onField(s[opp]).length;
    const control = me.control / (me.control + them.control || 1);
    s[side].possSum += control;
    const controlFactor = 0.5 + control;
    const tempoBoost = 0.85 + s[side].tempo / 100 * 0.3;
    const homeAdv = side === 'home' ? 1 + HOME_ADVANTAGE : 1;
    const themLine = s[opp].defensiveLine;
    const counter = Math.max(0, (themLine - 50) / 50) * (me.fwdPace / 80) * (s[side].style === 'quick_attack' ? 1.4 : 1) * 0.35;
    const lowLine = Math.max(0, (50 - themLine) / 50) * 0.12;
    let pChance = 0.045 * (me.attack / (them.defense || 1)) * controlFactor * tempoBoost * homeAdv * (1 + counter) * (1 - lowLine) + menDiff * 0.005;
    pChance = Math.max(0.006, Math.min(0.22, pChance));

    if (rand(s) < pChance) {
      const shooter = pickAttacker(s[side], s); if (!shooter) continue;
      s[side].stats.shots++;
      const gk = them.gk ? them.gk.goalkeeping * liveEff(them.gk) : 45;
      const pGoal = Math.max(0.10, Math.min(0.60, (shooter.shooting * liveEff(shooter) / (shooter.shooting * liveEff(shooter) + gk)) * 0.85));
      if (rand(s) < pGoal) {
        s[side].stats.onTarget++;
        if (side === 'home') s.scoreHome++; else s.scoreAway++;
        shooter.goals++; shooter.rating = Math.min(10, shooter.rating + 1.2);
        const mates = onField(s[side]).filter((p) => p.id !== shooter.id && p.position !== 'GK');
        const assist = mates.length && rand(s) < 0.65 ? mates[Math.floor(rand(s) * mates.length)] : undefined;
        if (assist) { assist.assists++; assist.rating = Math.min(10, assist.rating + 0.6); }
        s.events.push({ minute, type: 'goal', clubId: s[side].clubId, playerId: shooter.id, detail: { ...det, assist: assist?.id }, text: `${minute}${stoppageIdx ? '+' + stoppageIdx : ''}' ⚽ ГОЛ! ${shooter.name} (${s[side].name})${assist ? `, пас — ${assist.name}` : ''}. ${s.home.name} ${s.scoreHome}:${s.scoreAway} ${s.away.name}` });
      } else if (rand(s) < 0.6) {
        s[side].stats.onTarget++; if (rand(s) < 0.35) corner(s, side, minute, det);
        if (them.gk) them.gk.rating = Math.min(10, them.gk.rating + 0.2);
        s.events.push({ minute, type: 'save', clubId: s[side].clubId, playerId: shooter.id, text: `${minute}' Удар ${shooter.name} — сейв!` });
      } else {
        if (rand(s) < 0.45) corner(s, side, minute, det);
        s.events.push({ minute, type: 'shot', clubId: s[side].clubId, playerId: shooter.id, text: `${minute}' Удар ${shooter.name} — мимо!` });
      }
    }

    // Офсайд
    const pOff = Math.min(0.05, 0.018 * controlFactor * (0.7 + s[side].tempo / 100 * 0.5) * (1 + Math.max(0, (themLine - 50) / 50) * 0.9));
    if (rand(s) < pOff) { const a = pickAttacker(s[side], s); s[side].stats.offsides++; s.events.push({ minute, type: 'offside', clubId: s[side].clubId, playerId: a?.id, detail: det, text: `${minute}' Офсайд — ${a?.name ?? ''} (${s[side].name}) вне игры` }); }

    // Фол
    if (rand(s) < 0.03 * (0.6 + s[side].aggression / 100)) { s[side].stats.fouls++; if (rand(s) < 0.3) { const f = onField(s[side])[Math.floor(rand(s) * onField(s[side]).length)]; s.events.push({ minute, type: 'foul', clubId: s[side].clubId, playerId: f?.id, detail: det, text: `${minute}' Фол — ${f?.name ?? s[side].name}` }); } }

    // Карточки
    if (rand(s) < 0.006 * (0.5 + s[side].aggression / 100)) {
      const field = onField(s[side]); const off = field[Math.floor(rand(s) * field.length)];
      if (off) {
        s[side].stats.fouls++;
        off.yellow++;
        if (off.yellow >= 2) { off.red = true; off.onField = false; s[side].stats.yellow++; s[side].stats.red++; off.rating = Math.max(1, off.rating - 1.5); s.events.push({ minute, type: 'red_card', clubId: s[side].clubId, playerId: off.id, detail: det, text: `${minute}' 🟥 Вторая жёлтая — удаление! ${off.name} (${s[side].name})` }); autoRules(s, s[side], minute, { redId: off.id }); }
        else { s[side].stats.yellow++; off.rating = Math.max(1, off.rating - 0.4); s.events.push({ minute, type: 'yellow_card', clubId: s[side].clubId, playerId: off.id, detail: det, text: `${minute}' 🟨 Жёлтая — ${off.name} (${s[side].name})` }); }
      }
    }

    // Травмы
    if (rand(s) < 0.0015) { const field = onField(s[side]); const v = field[Math.floor(rand(s) * field.length)]; if (v && !v.injured) { v.injured = true; s.events.push({ minute, type: 'injury', clubId: s[side].clubId, playerId: v.id, detail: det, text: `${minute}' 🚑 Травма — ${v.name} (${s[side].name})` }); autoRules(s, s[side], minute, { injuredId: v.id }); } }

    autoRules(s, s[side], minute, {});
  }
}

function corner(s: MatchEngineState, side: 'home' | 'away', minute: number, det: Record<string, unknown>) {
  s[side].stats.corners++;
  s.events.push({ minute, type: 'corner', clubId: s[side].clubId, detail: det, text: `${minute}' Угловой — ${s[side].name}` });
}

function finalizeRatings(s: MatchEngineState) {
  for (const key of ['home', 'away'] as const) {
    const side = s[key]; const conceded = key === 'home' ? s.scoreAway : s.scoreHome;
    if (conceded === 0) for (const p of side.players) if ((p.position === 'GK' || p.position === 'DEF') && p.minutes > 0) p.rating = Math.min(10, p.rating + (p.position === 'GK' ? 0.8 : 0.3));
    const diff = key === 'home' ? s.scoreHome - s.scoreAway : s.scoreAway - s.scoreHome;
    const d = diff > 0 ? 0.3 : diff < 0 ? -0.3 : 0;
    for (const p of side.players) if (p.minutes > 0) p.rating = Math.max(1, Math.min(10, Math.round((p.rating + d) * 10) / 10));
  }
  const total = s.home.possSum + s.away.possSum || 1;
  s.home.stats.possession = Math.round(s.home.possSum / total * 100);
  s.away.stats.possession = 100 - s.home.stats.possession;
}

// ---- INSTANT / precompute: доигрываем до конца тем же движком ----
// scheduled — заранее известные замены (минута+клуб); применяются на своей минуте.
export function simulateToEnd(s: MatchEngineState, scheduled: { minute: number; clubId: string; outId: string; inId: string }[] = []): MatchEngineState {
  let guard = 0;
  while (s.period !== 'FULL' && guard++ < 500) {
    const nextMin = s.inStoppage ? (s.period === 'FIRST' ? 45 : 90) : s.minute + 1;
    for (const sub of scheduled) {
      if (sub.minute !== nextMin) continue;
      const side = s.home.clubId === sub.clubId ? s.home : s.away.clubId === sub.clubId ? s.away : null;
      if (side) applyCommand(s, { type: 'SUBSTITUTE', clubId: sub.clubId, outId: sub.outId, inId: sub.inId });
    }
    stepMatch(s);
  }
  return s;
}

// Стартовый состав (для отчёта: именно XI на свисток, не финальный после замен).
// Возвращает detailed slot как played position.
export function startingEleven(s: MatchEngineState) {
  const xi = (side: SideState) => side.players.filter((p) => p.started).map((p) => ({ name: p.name, slot: p.slot, position: p.detail || p.position }));
  return { home: { starters: xi(s.home) }, away: { starters: xi(s.away) } };
}

// ---- Данные для персистентности при finalize ----
export type Contribution = { playerId: string; minutes: number; goals: number; assists: number; yellow: number; red: number; cleanSheet: number; rating: number };
export function finalizeData(s: MatchEngineState) {
  const contributions: Record<string, Contribution> = {};
  const ratings: Record<string, number> = {};
  for (const key of ['home', 'away'] as const) {
    const conceded = key === 'home' ? s.scoreAway : s.scoreHome;
    for (const p of s[key].players) {
      if (p.minutes <= 0) continue;
      const cleanSheet = conceded === 0 && (p.position === 'GK' || p.position === 'DEF') ? 1 : 0;
      contributions[p.id] = { playerId: p.id, minutes: p.minutes, goals: p.goals, assists: p.assists, yellow: p.yellow, red: p.red ? 1 : 0, cleanSheet, rating: p.rating };
      ratings[p.id] = Math.round(p.rating * 10) / 10;
    }
  }
  return { homeScore: s.scoreHome, awayScore: s.scoreAway, stats: { home: s.home.stats, away: s.away.stats }, events: s.events, contributions, ratings };
}
