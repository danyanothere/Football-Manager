import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline, revealedAt, nextPendingGoal, actionId, type EngineEvent } from './visualActions.ts';

const H = 'home-club', A = 'away-club';
const ev = (minute: number, type: string, clubId: string | null, extra: Partial<EngineEvent> = {}): EngineEvent =>
  ({ minute, type, clubId, playerId: clubId ? 'p1' : null, text: `${minute}' ${type}`, ...extra });

test('buildTimeline: сортировка по минуте, гол после прочих событий той же минуты', () => {
  const events = [ev(30, 'goal', H), ev(30, 'foul', A), ev(10, 'yellow_card', A)];
  const tl = buildTimeline(events, H);
  assert.deepEqual(tl.map((a) => a.type), ['YELLOW_CARD', 'FOUL', 'GOAL']);
  assert.equal(tl[2].side, 'home');
  assert.equal(tl[1].side, 'away');
});

test('revealedAt: гол НЕ меняет счёт, пока его визуальная последовательность не завершена', () => {
  const events = [ev(30, 'goal', H), ev(30, 'foul', A)];
  const tl = buildTimeline(events, H);
  // playMin=30, ни один гол не «доигран»
  const before = revealedAt(tl, 30, new Set());
  assert.equal(before.hs, 0, 'счёт ещё 0 — гол визуально не раскрыт');
  assert.equal(before.revealed.some((a) => a.type === 'FOUL'), true, 'фол той же минуты уже показан');
  assert.equal(before.revealed.some((a) => a.type === 'GOAL'), false, 'гол ещё скрыт');
  // Помечаем голевое действие завершённым
  const goalId = tl.find((a) => a.type === 'GOAL')!.id;
  const after = revealedAt(tl, 30, new Set([goalId]));
  assert.equal(after.hs, 1, 'после анимации счёт стал 1');
  assert.equal(after.revealed.some((a) => a.type === 'GOAL'), true);
});

test('revealedAt: атрибуция home/away по side', () => {
  const events = [ev(20, 'goal', H), ev(40, 'goal', A), ev(70, 'goal', A)];
  const tl = buildTimeline(events, H);
  const done = new Set(tl.map((a) => a.id));
  const r = revealedAt(tl, 90, done);
  assert.equal(r.hs, 1);
  assert.equal(r.as, 2);
});

test('revealedAt: событие из будущего не раскрывается', () => {
  const tl = buildTimeline([ev(80, 'corner', H)], H);
  assert.equal(revealedAt(tl, 45, new Set()).revealed.length, 0);
  assert.equal(revealedAt(tl, 80, new Set()).revealed.length, 1);
});

test('nextPendingGoal: возвращает созревший незавершённый гол, затем undefined', () => {
  const events = [ev(30, 'goal', H), ev(60, 'goal', A)];
  const tl = buildTimeline(events, H);
  const g1 = nextPendingGoal(tl, 35, new Set());
  assert.equal(g1?.side, 'home');
  // Второй ещё не наступил по времени
  assert.equal(nextPendingGoal(tl, 35, new Set([g1!.id])), undefined);
  // После 60' появляется второй
  const g2 = nextPendingGoal(tl, 65, new Set([g1!.id]));
  assert.equal(g2?.side, 'away');
  assert.equal(nextPendingGoal(tl, 65, new Set([g1!.id, g2!.id])), undefined);
});

test('actionId стабилен и уникален по индексу (два гола одной минуты)', () => {
  const events = [ev(30, 'goal', H), ev(30, 'goal', H)];
  const ids = events.map((e, i) => actionId(e, i));
  assert.notEqual(ids[0], ids[1]);
  const tl = buildTimeline(events, H);
  const done = new Set([tl[0].id]);
  assert.equal(revealedAt(tl, 30, done).hs, 1, 'ровно один из двух голов раскрыт');
});
