import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMatchState, simulateToEnd, startingEleven, type MatchEngineState } from './liveEngine.ts';
import type { EngineTeam, EnginePlayer } from './engine.ts';

// Значения enum event_type в БД (миграции 0001 + 0012 + 0017) — source of truth.
// Если движок начнёт эмитить тип вне этого набора, пакетный INSERT в match_events
// упадёт целиком (ровно тот баг: 6:0, но «Голов не было»). Тест это ловит.
const DB_EVENT_TYPES = new Set([
  'kickoff', 'goal', 'shot', 'save', 'yellow_card', 'red_card', 'injury',
  'substitution', 'halftime', 'fulltime', 'chance', 'offside', 'foul', 'corner', 'stoppage',
]);

let pid = 0;
function pl(pos: EnginePlayer['position'], slot: string | null, ovr = 70): EnginePlayer {
  const id = 'p' + (pid++);
  return { id, name: `Игрок ${id}`, position: pos, slot: slot as EnginePlayer['slot'], pace: ovr, shooting: ovr, passing: ovr, dribbling: ovr, defending: ovr, physical: ovr, goalkeeping: ovr, fitness: 100, eff: 1 };
}
function team(clubId: string, ovr = 70): EngineTeam {
  pid = 0; // детерминированные id внутри команды не важны, важны позиции/slot
  return {
    clubId, name: clubId, style: 'possession', defensiveLine: 50, tempo: 50, aggression: 55,
    starters: [pl('GK', 'GK', ovr), pl('DEF', 'LB', ovr), pl('DEF', 'LCB', ovr), pl('DEF', 'RCB', ovr), pl('DEF', 'RB', ovr),
      pl('MID', 'LCM', ovr), pl('MID', 'CM', ovr), pl('MID', 'RCM', ovr), pl('MID', 'CAM', ovr), pl('FWD', 'ST', ovr), pl('FWD', 'CF', ovr)],
    bench: [pl('FWD', null, ovr), pl('MID', null, ovr), pl('DEF', null, ovr)],
    subRules: [],
  };
}
function played(seed: number, homeOvr = 70, awayOvr = 70): MatchEngineState {
  return simulateToEnd(createMatchState('fx', seed, team('H', homeOvr), team('A', awayOvr)));
}

test('ВСЕ типы событий движка есть в enum event_type БД (защита от класса бага stoppage)', () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 40; seed++) for (const e of played(seed).events) seen.add(e.type);
  assert.ok(seen.has('stoppage'), 'движок должен эмитить stoppage (иначе тест бессмысленный)');
  for (const t of seen) assert.ok(DB_EVENT_TYPES.has(t), `тип события '${t}' отсутствует в enum event_type БД → INSERT упал бы`);
});

test('ИНВАРИАНТ: count(goal events) == score для обеих сторон (любой seed)', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const s = played(seed);
    const hg = s.events.filter((e) => e.type === 'goal' && e.clubId === 'H').length;
    const ag = s.events.filter((e) => e.type === 'goal' && e.clubId === 'A').length;
    assert.equal(hg, s.scoreHome, `seed ${seed}: голы дома != счёт`);
    assert.equal(ag, s.scoreAway, `seed ${seed}: голы гостей != счёт`);
  }
});

test('SIX-GOAL: матч с крупным счётом → ровно столько GOAL-событий (нет «6:0 без голов»)', () => {
  let found: MatchEngineState | null = null;
  for (let seed = 1; seed <= 400 && !found; seed++) { const s = played(seed, 92, 45); if (s.scoreHome >= 6) found = s; }
  assert.ok(found, 'не удалось получить матч с 6+ голами — усилить перевес');
  const goals = found!.events.filter((e) => e.type === 'goal' && e.clubId === 'H').length;
  assert.equal(goals, found!.scoreHome);
  assert.ok(found!.scoreHome >= 6);
});

test('ИНВАРИАНТ: жёлтая статистика == числу карточных событий (yellow+red вторая жёлтая)', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const s = played(seed);
    for (const key of ['home', 'away'] as const) {
      const clubId = key === 'home' ? 'H' : 'A';
      const yc = s.events.filter((e) => (e.type === 'yellow_card' || e.type === 'red_card') && e.clubId === clubId).length;
      // stats.yellow инкрементируется на каждой карточке (в т.ч. второй жёлтой → red)
      assert.equal(s[key].stats.yellow, yc, `seed ${seed} ${key}: yellow stat != карточным событиям`);
    }
  }
});

test('СТАРТОВЫЙ XI: детальные позиции, ровно 11, вышедший на замену туда НЕ попадает', () => {
  const s = createMatchState('fx', 7, team('H'), team('A'));
  // Ручная замена нападающего на скамейку
  const out = s.home.players.find((p) => p.onField && p.position === 'FWD')!;
  const inn = s.home.players.find((p) => !p.onField)!;
  simulateToEnd(s, [{ minute: 60, clubId: 'H', outId: out.id, inId: inn.id }]);
  const xi = startingEleven(s);
  assert.equal(xi.home.starters.length, 11, 'стартовый состав — 11');
  assert.ok(xi.home.starters.every((p) => p.position && p.position !== 'DEF' && p.position !== 'MID' && p.position !== 'FWD'), 'позиции детальные (slot), не группы');
  assert.ok(xi.home.starters.some((p) => p.slot === out.slot), 'вышедший в старте игрок остаётся в стартовом XI');
  assert.ok(!xi.home.starters.find((p) => p.name === inn.name), 'вышедший на замену НЕ в стартовом XI');
  // Замена присутствует в событиях
  assert.ok(s.events.some((e) => e.type === 'substitution' && e.clubId === 'H'), 'замена сохранена как событие');
});

test('STOPPAGE: события добавленного времени помечены detail.stoppage (для 45+N / 90+N)', () => {
  const s = played(303);
  const stop = s.events.filter((e) => e.type === 'stoppage');
  assert.equal(stop.length, 2, 'два объявления добавленного времени (1-й и 2-й тайм)');
  // события внутри компенсированного времени несут detail.stoppage
  const inStoppage = s.events.filter((e) => (e.detail as { stoppage?: number })?.stoppage);
  assert.ok(inStoppage.every((e) => (e.detail as { stoppage: number }).stoppage >= 1));
});
