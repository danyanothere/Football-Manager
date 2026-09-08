// =====================================================================
//  ДВИЖОК МАТЧА — чистая функция симуляции.
//  Вход: две команды (состав + тактика + правила замен) и seed.
//  Выход: счёт, лента событий, вклад игроков (для статистики).
//  Детерминирован: одинаковый seed -> одинаковый матч (для повторов).
// =====================================================================

import type { PositionType, SlotCode, TacticStyle } from './types';
import { HOME_ADVANTAGE, MAX_SUBSTITUTIONS, FITNESS_SUB_THRESHOLD } from './config';

export type EnginePlayer = {
  id: string;
  name: string;
  position: PositionType;
  slot: SlotCode | null;
  pace: number; shooting: number; passing: number; dribbling: number;
  defending: number; physical: number; goalkeeping: number;
  fitness: number;            // 0..100 (для условия усталости)
  eff: number;                // множитель эффективности (fitness*morale*form*позиция)
};

export type SubRule = {
  priority: number;
  condition: 'injury' | 'red_card' | 'losing_after' | 'winning_after' | 'minute' | 'fitness_below';
  minute: number | null;
  out_player_id: string | null;
  in_player_id: string | null;
  out_position: PositionType | null;
};

export type EngineTeam = {
  clubId: string;
  name: string;
  style: TacticStyle;
  defensiveLine: number; // 0..100
  tempo: number;         // 0..100
  aggression: number;    // 0..100
  starters: EnginePlayer[]; // 11
  bench: EnginePlayer[];
  subRules: SubRule[];
};

export type MatchEvent = {
  minute: number;
  type: 'kickoff' | 'goal' | 'shot' | 'save' | 'yellow_card' | 'red_card' | 'injury' | 'substitution' | 'halftime' | 'fulltime' | 'chance' | 'offside' | 'foul' | 'corner' | 'stoppage';
  clubId?: string;
  playerId?: string;
  detail?: Record<string, unknown>;
  text: string;
};

export type PlayerContribution = {
  playerId: string;
  minutes: number;
  goals: number;
  assists: number;
  yellow: number;
  red: number;
  cleanSheet: number;
  rating: number;
};

export type TeamMatchStats = {
  possession: number;   // % владения
  shots: number;        // удары всего
  onTarget: number;     // удары в створ
  corners: number;      // угловые
  fouls: number;        // фолы
  offsides: number;     // офсайды
  yellow: number;       // жёлтые карточки
  red: number;          // красные карточки
};

export type MatchResult = {
  homeScore: number;
  awayScore: number;
  events: MatchEvent[];
  contributions: Record<string, PlayerContribution>;
  stats: { home: TeamMatchStats; away: TeamMatchStats };
};

// ---- Генератор псевдослучайных чисел с зерном (mulberry32) ----
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Модификаторы стиля игры: [атака, оборона, контроль(владение)]
const STYLE_MOD: Record<TacticStyle, { atk: number; def: number; ctrl: number }> = {
  possession:   { atk: 1.00, def: 1.00, ctrl: 1.20 },
  quick_attack: { atk: 1.15, def: 0.95, ctrl: 0.90 },
  long_ball:    { atk: 1.08, def: 0.98, ctrl: 0.80 },
  high_press:   { atk: 1.10, def: 1.05, ctrl: 1.05 },
  park_the_bus: { atk: 0.80, def: 1.25, ctrl: 0.85 },
};

function avg(nums: number[]) {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
}

// Структурный эффект схемы: больше ролей — сильнее в зоне, но с убывающей отдачей.
function structural(count: number, base: number, coef: number) {
  return 1 + Math.sign(count - base) * Math.sqrt(Math.abs(count - base)) * coef;
}

// Расчёт силовых показателей команды по её игрокам на поле (с учётом eff)
function ratings(team: EngineTeam, onField: EnginePlayer[]) {
  const gk = onField.find((p) => p.position === 'GK');
  const def = onField.filter((p) => p.position === 'DEF');
  const mid = onField.filter((p) => p.position === 'MID');
  const fwd = onField.filter((p) => p.position === 'FWD');
  const m = STYLE_MOD[team.style];
  const e = (p: EnginePlayer) => p.eff; // множитель эффективности

  // Структура схемы (кол-во ролей) — реальный trade-off с убывающей отдачей
  const atkForm = structural(fwd.length, 2, 0.05);
  const midForm = structural(mid.length, 4, 0.045);
  const defForm = structural(def.length, 4, 0.05);

  // Высокая линия обороны: + контроль/атака, но об этом «расплата» в контратаках (см. цикл)
  const lineCtrl = 1 + (team.defensiveLine - 50) / 50 * 0.12;
  const lineAtk = 1 + (team.defensiveLine - 50) / 50 * 0.06;

  const attack =
    (avg(fwd.map((p) => (p.shooting * 0.5 + p.pace * 0.25 + p.dribbling * 0.25) * e(p))) * 0.6 +
      avg(mid.map((p) => (p.passing * 0.6 + p.dribbling * 0.4) * e(p))) * 0.4) * m.atk * atkForm * lineAtk;

  const defense =
    (avg(def.map((p) => (p.defending * 0.6 + p.physical * 0.4) * e(p))) * 0.7 +
      (gk ? gk.goalkeeping * gk.eff : 40) * 0.3) * m.def * defForm;

  const control = avg(mid.map((p) => (p.passing * 0.6 + p.physical * 0.4) * e(p))) * m.ctrl * midForm * lineCtrl;

  const fwdPace = avg(fwd.map((p) => p.pace * e(p))); // для контратак

  return { attack, defense, control, gk, fwdPace };
}

export type ManualSub = { minute: number; side: 'home' | 'away'; outId: string; inId: string };

export function simulateMatch(home: EngineTeam, away: EngineTeam, seed: number, manualSubs: ManualSub[] = []): MatchResult {
  const rnd = mulberry32(seed);
  const events: MatchEvent[] = [];

  // Игроки на поле (мутируется при заменах/удалениях)
  const field: Record<'home' | 'away', EnginePlayer[]> = {
    home: [...home.starters],
    away: [...away.starters],
  };
  const benchLeft: Record<'home' | 'away', EnginePlayer[]> = {
    home: [...home.bench],
    away: [...away.bench],
  };
  const teams = { home, away };

  // Учёт для статистики
  const contrib: Record<string, PlayerContribution> = {};
  const ensure = (p: EnginePlayer, startMin = 0) => {
    if (!contrib[p.id]) {
      contrib[p.id] = { playerId: p.id, minutes: 0, goals: 0, assists: 0, yellow: 0, red: 0, cleanSheet: 0, rating: 6.0 };
      contrib[p.id].minutes = 90 - startMin;
    }
    return contrib[p.id];
  };
  [...field.home, ...field.away].forEach((p) => ensure(p, 0));

  const yellowCount: Record<string, number> = {};
  const sentOff = new Set<string>();
  const injured = new Set<string>();
  const usedRules = new Set<number>(); // индексы применённых правил
  const subsCount: Record<'home' | 'away', number> = { home: 0, away: 0 }; // лимит замен

  let homeScore = 0, awayScore = 0;

  // Командная статистика матча
  const blankStats = (): TeamMatchStats => ({ possession: 0, shots: 0, onTarget: 0, corners: 0, fouls: 0, offsides: 0, yellow: 0, red: 0 });
  const stats: Record<'home' | 'away', TeamMatchStats> = { home: blankStats(), away: blankStats() };
  // Угловой как отдельное событие (не только счётчик)
  const corner = (side: 'home' | 'away', minute: number) => {
    stats[side].corners++;
    events.push({ minute, type: 'corner', clubId: teams[side].clubId, text: `${minute}' Угловой — ${teams[side].name}` });
  };
  const possSum: Record<'home' | 'away', number> = { home: 0, away: 0 };

  events.push({ minute: 0, type: 'kickoff', text: `Стартовый свисток! ${home.name} — ${away.name}` });

  // Применение правил замен для одной стороны
  function applyRules(side: 'home' | 'away', minute: number, ctx: { injuredId?: string; redId?: string }) {
    const team = teams[side];
    const rules = [...team.subRules].sort((a, b) => a.priority - b.priority);
    const score = side === 'home' ? homeScore - awayScore : awayScore - homeScore;

    // Лимит обычных замен (удаления не считаются)
    if (subsCount[side] >= MAX_SUBSTITUTIONS) return;

    for (let i = 0; i < rules.length; i++) {
      if (usedRules.has(team === home ? i : 100 + i)) continue;
      const r = rules[i];
      let fire = false;
      let tiredIdx = -1;
      if (r.condition === 'injury' && ctx.injuredId) fire = true;
      else if (r.condition === 'red_card' && ctx.redId) fire = true;
      else if (r.condition === 'losing_after' && r.minute != null && minute >= r.minute && score < 0) fire = true;
      else if (r.condition === 'winning_after' && r.minute != null && minute >= r.minute && score > 0) fire = true;
      else if (r.condition === 'minute' && r.minute != null && minute >= r.minute) fire = true;
      else if (r.condition === 'fitness_below' && r.minute != null && minute >= r.minute) {
        tiredIdx = field[side].findIndex((p) => p.position !== 'GK' && p.fitness < FITNESS_SUB_THRESHOLD);
        if (tiredIdx >= 0) fire = true;
      }
      if (!fire) continue;

      // Кого убрать
      let outIdx = -1;
      if (r.out_player_id) outIdx = field[side].findIndex((p) => p.id === r.out_player_id);
      else if (ctx.injuredId) outIdx = field[side].findIndex((p) => p.id === ctx.injuredId);
      else if (tiredIdx >= 0) outIdx = tiredIdx;
      else if (r.out_position) outIdx = field[side].findIndex((p) => p.position === r.out_position);
      if (outIdx === -1) continue;

      // Кого выпустить
      let inIdx = -1;
      if (r.in_player_id) inIdx = benchLeft[side].findIndex((p) => p.id === r.in_player_id);
      if (inIdx === -1 && r.out_position) inIdx = benchLeft[side].findIndex((p) => p.position === r.out_position);
      if (inIdx === -1) inIdx = benchLeft[side].findIndex((p) => p.position === field[side][outIdx].position);
      if (inIdx === -1) continue;

      const outP = field[side][outIdx];
      const inP = benchLeft[side].splice(inIdx, 1)[0];
      field[side][outIdx] = inP;
      const c = ensure(inP, minute);
      c.minutes = 90 - minute;
      usedRules.add(team === home ? i : 100 + i);
      subsCount[side]++;
      events.push({
        minute, type: 'substitution', clubId: team.clubId, playerId: inP.id,
        detail: { out: outP.id, in: inP.id },
        text: `${minute}' Замена (${team.name}): ${inP.name} вместо ${outP.name}`,
      });
      return; // одно правило за событие
    }
  }

  // Основной цикл: 90 минут
  for (let minute = 1; minute <= 90; minute++) {
    if (minute === 45) {
      events.push({ minute, type: 'halftime', text: `Перерыв. ${home.name} ${homeScore}:${awayScore} ${away.name}. Команды меняются сторонами.` });
    }

    // Ручные замены менеджера на этой минуте (приоритет над авто-правилами)
    for (const ms of manualSubs) {
      if (ms.minute !== minute) continue;
      const side = ms.side;
      if (subsCount[side] >= MAX_SUBSTITUTIONS) continue;
      const outIdx = field[side].findIndex((p) => p.id === ms.outId && !sentOff.has(p.id));
      const inIdx = benchLeft[side].findIndex((p) => p.id === ms.inId);
      if (outIdx === -1 || inIdx === -1) continue;
      const outP = field[side][outIdx];
      const inP = benchLeft[side].splice(inIdx, 1)[0];
      field[side][outIdx] = inP;
      const c = ensure(inP, minute); c.minutes = 90 - minute;
      subsCount[side]++;
      events.push({
        minute, type: 'substitution', clubId: teams[side].clubId, playerId: inP.id,
        detail: { out: outP.id, in: inP.id, manual: true },
        text: `${minute}' Замена (${teams[side].name}): ${inP.name} вместо ${outP.name}`,
      });
    }

    for (const side of ['home', 'away'] as const) {
      const opp = side === 'home' ? 'away' : 'home';
      const me = ratings(teams[side], field[side]);
      const them = ratings(teams[opp], field[opp]);

      // Численное преимущество при удалении соперника
      const menDiff = field[side].length - field[opp].length;

      // Владение мячом влияет на частоту моментов (0.5 = поровну)
      const control = me.control / (me.control + them.control || 1);
      const controlFactor = 0.5 + control; // ~1.0 при равном владении
      const tempoBoost = 0.85 + (teams[side].tempo / 100) * 0.3;

      // Накопление владения (усредним в конце)
      possSum[side] += control;

      // Преимущество хозяев
      const homeAdv = side === 'home' ? 1 + HOME_ADVANTAGE : 1;

      // Расплата за линию обороны соперника: высокая линия уязвима для скорости/контратак
      const themLine = teams[opp].defensiveLine;
      const counter = Math.max(0, (themLine - 50) / 50) * (me.fwdPace / 80) * (teams[side].style === 'quick_attack' ? 1.4 : 1) * 0.35;
      const lowLine = Math.max(0, (50 - themLine) / 50) * 0.12; // низкая линия соперника = крепче оборона

      // Вероятность голевого момента в эту минуту
      let pChance = 0.045 * (me.attack / (them.defense || 1)) * controlFactor * tempoBoost * homeAdv * (1 + counter) * (1 - lowLine);
      pChance += menDiff * 0.005;
      pChance = Math.max(0.006, Math.min(0.22, pChance));

      if (rnd() < pChance) {
        const shooter = pickAttacker(field[side], rnd);
        if (!shooter) continue;
        stats[side].shots++;
        // Конвертация момента в гол: удар vs вратарь
        const gkRating = them.gk ? them.gk.goalkeeping : 45;
        const pGoal = Math.max(0.10, Math.min(0.60, (shooter.shooting / (shooter.shooting + gkRating)) * 0.85));
        if (rnd() < pGoal) {
          stats[side].onTarget++;
          if (side === 'home') homeScore++; else awayScore++;
          const assist = pickAssist(field[side], shooter, rnd);
          ensure(shooter).goals++;
          ensure(shooter).rating += 1.2;
          if (assist) { ensure(assist).assists++; ensure(assist).rating += 0.6; }
          events.push({
            minute, type: 'goal', clubId: teams[side].clubId, playerId: shooter.id,
            detail: { assist: assist?.id },
            text: `${minute}' ⚽ ГОЛ! ${shooter.name} (${teams[side].name})${assist ? `, пас — ${assist.name}` : ''}. ${home.name} ${homeScore}:${awayScore} ${away.name}`,
          });
        } else if (rnd() < 0.6) {
          // Удар в створ — сейв вратаря
          stats[side].onTarget++;
          if (rnd() < 0.35) corner(side, minute);
          ensure(shooter).rating += 0.15;
          if (them.gk) ensure(them.gk).rating += 0.2;
          events.push({
            minute, type: 'save', clubId: teams[side].clubId, playerId: shooter.id,
            text: `${minute}' Удар ${shooter.name} — ${them.gk ? `сейв (${them.gk.name})` : 'мимо'}!`,
          });
        } else {
          // Мимо / заблокирован — часто угловой
          if (rnd() < 0.45) corner(side, minute);
          ensure(shooter).rating += 0.05;
          events.push({
            minute, type: 'shot', clubId: teams[side].clubId, playerId: shooter.id,
            text: `${minute}' Удар ${shooter.name} — мимо!`,
          });
        }
      }

      // Офсайд: ловушка соперника (его высокая линия) + давление/темп атаки.
      // Высокая линия обороны THEM => больше офсайдов у атакующего side.
      const themLineOff = teams[opp].defensiveLine;
      const pOff = 0.018 * controlFactor * (0.7 + (teams[side].tempo / 100) * 0.5)
        * (1 + Math.max(0, (themLineOff - 50) / 50) * 0.9);
      if (rnd() < Math.min(0.05, pOff)) {
        const a = pickAttacker(field[side], rnd);
        stats[side].offsides++;
        events.push({
          minute, type: 'offside', clubId: teams[side].clubId, playerId: a?.id,
          text: `${minute}' Офсайд — ${a?.name ?? 'нападающий'} (${teams[side].name}) вне игры`,
        });
      }

      // Фолы (помимо карточек): небольшой шанс, растёт от агрессии
      if (rnd() < 0.03 * (0.6 + teams[side].aggression / 100)) {
        stats[side].fouls++;
        // Часть фолов попадает в ленту как значимое событие
        if (rnd() < 0.3) {
          const f = field[side][Math.floor(rnd() * field[side].length)];
          events.push({ minute, type: 'foul', clubId: teams[side].clubId, playerId: f?.id, text: `${minute}' Фол — ${f?.name ?? teams[side].name}` });
        }
      }

      // Карточки (реже, зависит от агрессии)
      const pCard = 0.006 * (0.5 + teams[side].aggression / 100);
      if (rnd() < pCard) {
        const off = field[side][Math.floor(rnd() * field[side].length)];
        if (off && !sentOff.has(off.id)) {
          stats[side].fouls++;
          yellowCount[off.id] = (yellowCount[off.id] ?? 0) + 1;
          if (yellowCount[off.id] >= 2) {
            sentOff.add(off.id);
            stats[side].yellow++; stats[side].red++;
            ensure(off).red++; ensure(off).rating -= 1.5;
            const oi = field[side].findIndex((p) => p.id === off.id);
            if (oi >= 0) field[side].splice(oi, 1);
            events.push({ minute, type: 'red_card', clubId: teams[side].clubId, playerId: off.id, text: `${minute}' 🟥 Вторая жёлтая — удаление! ${off.name} (${teams[side].name})` });
            applyRules(side, minute, { redId: off.id });
          } else {
            stats[side].yellow++;
            ensure(off).yellow++; ensure(off).rating -= 0.4;
            events.push({ minute, type: 'yellow_card', clubId: teams[side].clubId, playerId: off.id, text: `${minute}' 🟨 Жёлтая — ${off.name} (${teams[side].name})` });
          }
        }
      }

      // Травмы (редко)
      if (rnd() < 0.0015) {
        const victim = field[side][Math.floor(rnd() * field[side].length)];
        if (victim && !injured.has(victim.id)) {
          injured.add(victim.id);
          events.push({ minute, type: 'injury', clubId: teams[side].clubId, playerId: victim.id, text: `${minute}' 🚑 Травма — ${victim.name} (${teams[side].name})` });
          applyRules(side, minute, { injuredId: victim.id });
        }
      }

      // Правила по минуте/счёту (не привязанные к событию)
      applyRules(side, minute, {});
    }
  }

  // Сухие матчи + финальные оценки
  for (const side of ['home', 'away'] as const) {
    const conceded = side === 'home' ? awayScore : homeScore;
    if (conceded === 0) {
      const gk = field[side].find((p) => p.position === 'GK');
      if (gk) { ensure(gk).cleanSheet = 1; ensure(gk).rating += 0.8; }
      field[side].filter((p) => p.position === 'DEF').forEach((p) => { ensure(p).cleanSheet = 1; ensure(p).rating += 0.3; });
    }
    // Победа/поражение слегка двигает общую оценку
    const diff = side === 'home' ? homeScore - awayScore : awayScore - homeScore;
    const delta = diff > 0 ? 0.3 : diff < 0 ? -0.3 : 0;
    field[side].forEach((p) => { ensure(p).rating += delta; });
  }

  // Ограничим рейтинг 1..10
  for (const id in contrib) {
    contrib[id].rating = Math.max(1, Math.min(10, Math.round(contrib[id].rating * 10) / 10));
  }

  // Владение % (из накопленных долей контроля)
  const totalPoss = possSum.home + possSum.away || 1;
  stats.home.possession = Math.round((possSum.home / totalPoss) * 100);
  stats.away.possession = 100 - stats.home.possession;

  events.push({ minute: 90, type: 'fulltime', text: `Финальный свисток! ${home.name} ${homeScore}:${awayScore} ${away.name}` });

  return { homeScore, awayScore, events, contributions: contrib, stats: { home: stats.home, away: stats.away } };
}

// Выбор бьющего: вес по атакующим качествам, чаще нападающие
function pickAttacker(onField: EnginePlayer[], rnd: () => number): EnginePlayer | undefined {
  const pool = onField.filter((p) => p.position !== 'GK');
  if (!pool.length) return undefined;
  const weights = pool.map((p) => {
    const base = p.shooting + p.pace * 0.5;
    const posMul = p.position === 'FWD' ? 2.2 : p.position === 'MID' ? 1.1 : 0.4;
    return base * posMul;
  });
  return weightedPick(pool, weights, rnd);
}

function pickAssist(onField: EnginePlayer[], shooter: EnginePlayer, rnd: () => number): EnginePlayer | undefined {
  if (rnd() < 0.25) return undefined; // соло-гол
  const pool = onField.filter((p) => p.id !== shooter.id && p.position !== 'GK');
  if (!pool.length) return undefined;
  const weights = pool.map((p) => p.passing + (p.position === 'MID' ? 20 : 0));
  return weightedPick(pool, weights, rnd);
}

function weightedPick<T>(items: T[], weights: number[], rnd: () => number): T {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rnd() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}
