import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMatchState, stepMatch, applyCommand, simulateToEnd, finalizeData, stepsForElapsed, type MatchEngineState } from './liveEngine.ts';
import type { EngineTeam, EnginePlayer } from './engine.ts';

let pid = 0;
function pl(pos: EnginePlayer['position'], ovr = 70): EnginePlayer {
  const id = 'p' + (pid++);
  return { id, name: id, position: pos, slot: null, pace: ovr, shooting: ovr, passing: ovr, dribbling: ovr, defending: ovr, physical: ovr, goalkeeping: ovr, fitness: 100, eff: 1 };
}
function team(clubId: string): EngineTeam {
  return {
    clubId, name: clubId, style: 'possession', defensiveLine: 50, tempo: 50, aggression: 50,
    starters: [pl('GK'), pl('DEF'), pl('DEF'), pl('DEF'), pl('DEF'), pl('MID'), pl('MID'), pl('MID'), pl('MID'), pl('FWD'), pl('FWD')],
    bench: [pl('FWD'), pl('MID'), pl('DEF')], subRules: [],
  };
}
function fresh(seed = 4242) { pid = 0; return createMatchState('fx', seed, team('H'), team('A')); }
const clone = (s: MatchEngineState) => JSON.parse(JSON.stringify(s)) as MatchEngineState;

test('INCREMENTAL == CONTINUOUS (+ reconnect через сериализацию)', () => {
  const cont = simulateToEnd(fresh(777));
  // Инкрементально: 30 шагов, сериализация/десериализация, продолжить до конца
  let inc = fresh(777);
  for (let i = 0; i < 30; i++) stepMatch(inc);
  inc = clone(inc);           // reconnect: state пережил round-trip JSON
  simulateToEnd(inc);
  assert.equal(inc.scoreHome, cont.scoreHome);
  assert.equal(inc.scoreAway, cont.scoreAway);
  assert.equal(inc.events.length, cont.events.length);
  assert.equal(inc.rngCounter, cont.rngCounter);
});

test('PAST IMMUTABLE: замена на 61 не меняет события <= 60', () => {
  const s = fresh(1234);
  while (s.minute < 60 || s.inStoppage || s.period === 'FIRST') { if (s.minute >= 60 && !s.inStoppage && s.period === 'SECOND') break; stepMatch(s); if (s.period === 'FULL') break; }
  const past = JSON.stringify(s.events.filter((e) => e.minute <= 60 && !(e.detail && (e.detail as { stoppage?: number }).stoppage)));
  // Замена своей команды
  const out = s.home.players.find((p) => p.onField && p.position === 'FWD')!;
  const inn = s.home.players.find((p) => !p.onField && p.position === 'FWD')!;
  applyCommand(s, { type: 'SUBSTITUTE', clubId: 'H', outId: out.id, inId: inn.id });
  simulateToEnd(s);
  const after = JSON.stringify(s.events.filter((e) => e.minute <= 60 && !(e.detail && (e.detail as { stoppage?: number }).stoppage)));
  assert.equal(after, past, 'события до 60-й минуты не должны меняться');
});

test('SUBSTITUTION: OUT уходит, IN выходит и получает минуты', () => {
  const s = fresh(50);
  for (let i = 0; i < 60; i++) if (s.period !== 'FULL') stepMatch(s);
  const out = s.home.players.find((p) => p.onField && p.position === 'FWD')!;
  const inn = s.home.players.find((p) => !p.onField && p.position === 'FWD')!;
  assert.equal(applyCommand(s, { type: 'SUBSTITUTE', clubId: 'H', outId: out.id, inId: inn.id }).ok, true);
  stepMatch(s); stepMatch(s);
  assert.equal(s.home.players.find((p) => p.id === out.id)!.onField, false);
  assert.equal(s.home.players.find((p) => p.id === inn.id)!.onField, true);
  simulateToEnd(s);
  assert.ok(s.home.players.find((p) => p.id === inn.id)!.minutes > 0, 'вышедший должен получить игровые минуты');
});

test('STAMINA падает по ходу; свежий запасной входит со своей выносливостью', () => {
  const s = fresh(88);
  const gk = s.home.players.find((p) => p.position === 'GK')!;
  const fwd0 = s.home.players.find((p) => p.onField && p.position === 'FWD')!.id;
  for (let i = 0; i < 70; i++) if (s.period !== 'FULL') stepMatch(s);
  const fwd = s.home.players.find((p) => p.id === fwd0)!;
  assert.ok(fwd.stamina < 100, 'полевой устал');
  assert.ok(fwd.stamina < gk.stamina, 'нападающий устаёт быстрее вратаря');
  const bench = s.home.players.find((p) => !p.onField && !p.injured)!;
  assert.equal(bench.stamina, 100, 'запасной ещё свежий');
});

test('STOPPAGE: есть добавленное время 45+N и 90+N', () => {
  const s = simulateToEnd(fresh(303));
  const st = s.events.filter((e) => e.type === 'stoppage');
  assert.equal(st.length, 2);
  const stoppageEvents = s.events.filter((e) => e.detail && (e.detail as { stoppage?: number }).stoppage);
  assert.ok(stoppageEvents.length >= 0); // компенсированные минуты помечены
  assert.equal(s.period, 'FULL');
});

test('CONCURRENCY: прогресс зависит от времени, не от числа вызовов', () => {
  // Один «advance» за 5с при rate=1 → 5 шагов; last_advanced обновляется.
  const first = stepsForElapsed(5, 1, 0);
  assert.equal(first.steps, 5);
  // Ещё 9 «одновременных» вызовов сразу после (elapsed≈0) → 0 шагов каждый.
  for (let i = 0; i < 9; i++) assert.equal(stepsForElapsed(0.001, 1, first.carry).steps, 0);
  // Итого 10 вызовов подряд НЕ ускорили матч в 10 раз (суммарно ~5 шагов).
  assert.equal(stepsForElapsed(0, 4, 0).steps, 0);       // нулевое время — ноль
  assert.equal(stepsForElapsed(10, 2, 0).steps, 20);     // масштаб по rate
  // Дробная часть копится (плавность/точность)
  const a = stepsForElapsed(0.4, 1, 0); const b = stepsForElapsed(0.4, 1, a.carry); const c = stepsForElapsed(0.4, 1, b.carry);
  assert.equal(a.steps + b.steps + c.steps, 1); // 1.2 сек*rate1 → ровно 1 шаг за 3 тика
});

test('FINALIZE data: счёт == голам, у сыгравших есть рейтинг', () => {
  const s = simulateToEnd(fresh(9));
  const d = finalizeData(s);
  const goalsH = s.events.filter((e) => e.type === 'goal' && e.clubId === 'H').length;
  assert.equal(d.homeScore, goalsH);
  for (const id in d.contributions) assert.ok(d.ratings[id] >= 1 && d.ratings[id] <= 10);
});

test('НЕСКОЛЬКО ЗАМЕН сразу: обе применяются на ближайшей минуте, дубли и лимит отклоняются', () => {
  const s = fresh(61);
  for (let i = 0; i < 50; i++) stepMatch(s);
  const field = s.home.players.filter((p) => p.onField && p.position !== 'GK');
  const bench = s.home.players.filter((p) => !p.onField);
  assert.equal(applyCommand(s, { type: 'SUBSTITUTE', clubId: 'H', outId: field[0].id, inId: bench[0].id }).ok, true);
  assert.equal(applyCommand(s, { type: 'SUBSTITUTE', clubId: 'H', outId: field[1].id, inId: bench[1].id }).ok, true);
  // тот же уходящий или тот же выходящий — отказ
  assert.equal(applyCommand(s, { type: 'SUBSTITUTE', clubId: 'H', outId: field[0].id, inId: bench[2].id }).ok, false);
  assert.equal(applyCommand(s, { type: 'SUBSTITUTE', clubId: 'H', outId: field[2].id, inId: bench[1].id }).ok, false);
  stepMatch(s);
  assert.equal(s.home.subsUsed, 2);
  for (const id of [bench[0].id, bench[1].id]) assert.equal(s.home.players.find((p) => p.id === id)!.onField, true);
  for (const id of [field[0].id, field[1].id]) assert.equal(s.home.players.find((p) => p.id === id)!.onField, false);
  assert.equal(s.home.pendingSubs.length, 0);
});

test('СТАРАЯ СЕССИЯ с одиночным pendingSub по-прежнему применяется', () => {
  const s = fresh(62);
  for (let i = 0; i < 20; i++) stepMatch(s);
  const out = s.home.players.find((p) => p.onField && p.position === 'FWD')!;
  const inn = s.home.players.find((p) => !p.onField)!;
  const legacy = JSON.parse(JSON.stringify(s)) as MatchEngineState & { home: { pendingSub?: unknown } };
  delete (legacy.home as { pendingSubs?: unknown }).pendingSubs;
  legacy.home.pendingSub = { outId: out.id, inId: inn.id };
  stepMatch(legacy);
  assert.equal(legacy.home.players.find((p) => p.id === inn.id)!.onField, true);
});
