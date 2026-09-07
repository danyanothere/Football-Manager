// Тест логики таблицы и порядка туров.
// Запуск: npm test  (node --test, встроенный раннер, TS через strip-types)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyResult, sortStandings, nextScheduledRound, blankRow, type StandRow, type FixtureLite } from './standings.ts';

test('победа даёт 3 очка, ничья 1, поражение 0', () => {
  const win = applyResult(undefined, 'A', 2, 0);
  assert.equal(win.points, 3);
  assert.equal(win.won, 1);

  const draw = applyResult(undefined, 'A', 1, 1);
  assert.equal(draw.points, 1);
  assert.equal(draw.drawn, 1);

  const loss = applyResult(undefined, 'A', 0, 2);
  assert.equal(loss.points, 0);
  assert.equal(loss.lost, 1);
});

test('результаты накапливаются по нескольким матчам', () => {
  let r: StandRow = blankRow('A');
  r = applyResult(r, 'A', 3, 1); // W
  r = applyResult(r, 'A', 1, 1); // D
  r = applyResult(r, 'A', 0, 2); // L
  assert.equal(r.played, 3);
  assert.equal(r.points, 4);      // 3 + 1 + 0
  assert.equal(r.gf, 4);
  assert.equal(r.ga, 4);
  assert.equal(r.won, 1);
  assert.equal(r.drawn, 1);
  assert.equal(r.lost, 1);
});

test('сортировка: очки → разница мячей → забитые', () => {
  const rows: StandRow[] = [
    { club_id: 'low', played: 2, won: 1, drawn: 0, lost: 1, gf: 2, ga: 2, points: 3 },
    { club_id: 'gd', played: 2, won: 2, drawn: 0, lost: 0, gf: 5, ga: 1, points: 6 },   // те же очки, лучше РМ
    { club_id: 'gf', played: 2, won: 2, drawn: 0, lost: 0, gf: 3, ga: 1, points: 6 },   // те же очки, хуже РМ но проверим забитые ниже
    { club_id: 'gd2', played: 2, won: 2, drawn: 0, lost: 0, gf: 6, ga: 2, points: 6 },  // РМ +4 как gd, больше забитых
  ];
  const sorted = sortStandings(rows);
  // Больше очков — выше; среди равных по очкам решает РМ (+4) затем забитые
  assert.equal(sorted[0].club_id, 'gd2'); // РМ +4, забито 6
  assert.equal(sorted[1].club_id, 'gd');  // РМ +4, забито 5
  assert.equal(sorted[2].club_id, 'gf');  // РМ +2
  assert.equal(sorted[3].club_id, 'low'); // меньше очков
});

test('порядок туров: берётся ближайший несыгранный тур клуба', () => {
  const fixtures: FixtureLite[] = [
    { round: 1, home_club_id: 'A', away_club_id: 'B', status: 'finished' },
    { round: 2, home_club_id: 'C', away_club_id: 'A', status: 'scheduled' },
    { round: 3, home_club_id: 'A', away_club_id: 'D', status: 'scheduled' },
  ];
  assert.equal(nextScheduledRound(fixtures, 'A'), 2);

  // После того как тур 2 сыгран — следующий тур 3
  fixtures[1].status = 'finished';
  assert.equal(nextScheduledRound(fixtures, 'A'), 3);

  // Все сыграны — туров больше нет
  fixtures[2].status = 'finished';
  assert.equal(nextScheduledRound(fixtures, 'A'), null);
});
