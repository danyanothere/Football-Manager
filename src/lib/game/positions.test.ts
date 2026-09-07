import { test } from 'node:test';
import assert from 'node:assert/strict';
import { positionGroup, slotCompatibility, slotNatural } from './positions.ts';

test('positionGroup сводит детальные позиции к группам', () => {
  assert.equal(positionGroup('GK'), 'GK');
  assert.equal(positionGroup('CB'), 'DEF');
  assert.equal(positionGroup('LB'), 'DEF');
  assert.equal(positionGroup('CDM'), 'MID');
  assert.equal(positionGroup('CAM'), 'MID');
  assert.equal(positionGroup('LW'), 'FWD');
  assert.equal(positionGroup('ST'), 'FWD');
});

test('slotNatural сводит парные слоты к роли', () => {
  assert.equal(slotNatural('LCB'), 'CB');
  assert.equal(slotNatural('RCM'), 'CM');
  assert.equal(slotNatural('LST'), 'ST');
  assert.equal(slotNatural('LB'), 'LB');
});

test('slotCompatibility: точное совпадение — best', () => {
  assert.equal(slotCompatibility('LCB', 'CB').tier, 'best');
  assert.equal(slotCompatibility('ST', 'ST').factor, 1);
});

test('slotCompatibility: полевой на GK и вратарь в поле — invalid (0.5)', () => {
  assert.equal(slotCompatibility('GK', 'CB').tier, 'invalid');
  assert.equal(slotCompatibility('ST', 'GK').tier, 'invalid');
  assert.equal(slotCompatibility('GK', 'CB').factor, 0.5);
});

test('slotCompatibility: соседняя позиция — good, дальняя в группе — ok/bad', () => {
  assert.equal(slotCompatibility('CDM', 'CM').tier, 'good');
  assert.equal(slotCompatibility('LB', 'CB').tier, 'ok');
  // Нападающий в защите — другая группа → bad, множитель ниже
  const cross = slotCompatibility('LCB', 'ST');
  assert.equal(cross.tier, 'bad');
  assert.ok(cross.factor <= 0.8);
});
