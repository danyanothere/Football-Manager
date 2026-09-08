// Тесты server-authoritative логики: HUMAN/BOT, готовность, публикация, тур.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getClubControllerType } from './controller.ts';
import { matchReadiness, shouldPublish, roundComplete, reportAccess, LC, type Side } from './lifecycle.ts';

const H = (submitted: boolean): Side => ({ controller: 'HUMAN', submitted });
const B: Side = { controller: 'BOT', submitted: false };

test('HUMAN/BOT определяется только по owner_id', () => {
  assert.equal(getClubControllerType({ owner_id: 'u1' }), 'HUMAN');
  assert.equal(getClubControllerType({ owner_id: null }), 'BOT');
});

test('BOT vs BOT — готов сразу, обоих ботов надо создать', () => {
  const r = matchReadiness(B, B, 0, null);
  assert.equal(r.ready, true);
  assert.deepEqual(r.botsToCreate, ['home', 'away']);
  assert.equal(r.waitingOnHuman, false);
});

test('HUMAN vs BOT — не готов пока человек не подал; бот создаётся', () => {
  const notReady = matchReadiness(H(false), B, 0, null);
  assert.equal(notReady.ready, false);
  assert.equal(notReady.waitingOnHuman, true);
  assert.deepEqual(notReady.botsToCreate, ['away']);

  const ready = matchReadiness(H(true), B, 0, null);
  assert.equal(ready.ready, true);
  assert.equal(ready.waitingOnHuman, false);
});

test('HUMAN vs HUMAN — готов только когда оба подали', () => {
  assert.equal(matchReadiness(H(true), H(false), 0, null).ready, false);
  assert.equal(matchReadiness(H(false), H(true), 0, null).ready, false);
  assert.equal(matchReadiness(H(true), H(true), 0, null).ready, true);
});

test('Дедлайн переводит матч в готов даже без submission человека', () => {
  const before = matchReadiness(H(false), H(true), 100, 200);
  assert.equal(before.ready, false);
  assert.equal(before.waitingOnHuman, true);

  const after = matchReadiness(H(false), H(true), 300, 200);
  assert.equal(after.ready, true);
  assert.equal(after.waitingOnHuman, false); // дедлайн снял ожидание
});

test('Публикация: нет людей → сразу; иначе по просмотру или дедлайну', () => {
  assert.equal(shouldPublish([], 0, null), true);                       // BOT-BOT
  assert.equal(shouldPublish([{ done: true }, { done: true }], 0, null), true);
  assert.equal(shouldPublish([{ done: true }, { done: false }], 100, 200), false);
  assert.equal(shouldPublish([{ done: true }, { done: false }], 300, 200), true); // дедлайн
});

test('Доступ к отчёту: досмотревший НИКОГДА не попадает на гейт', () => {
  // Опубликован — отчёт всем
  assert.equal(reportAccess(true, false, false), 'report');
  assert.equal(reportAccess(true, true, true), 'report');
  // Не опубликован: участник досмотрел → отчёт (главный фикс бага)
  assert.equal(reportAccess(false, true, true), 'report');
  // Участник ещё не смотрел → гейт
  assert.equal(reportAccess(false, true, false), 'gate');
  // Не участник, не опубликован → в матч-центр
  assert.equal(reportAccess(false, false, false), 'deny');
});

test('Тур завершён только когда все фикстуры терминальны', () => {
  assert.equal(roundComplete([{ lifecycle: LC.PUBLISHED }, { lifecycle: LC.PUBLISHED }]), true);
  assert.equal(roundComplete([{ lifecycle: LC.PUBLISHED }, { lifecycle: LC.HIDDEN }]), false);
  assert.equal(roundComplete([{ lifecycle: LC.PUBLISHED }, { lifecycle: LC.CANCELLED }]), true);
  assert.equal(roundComplete([]), false);
});
