import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from './finance-summary.ts';

test('стартовый капитал не входит в доходы сезона', () => {
  const s = summarize([
    { type: 'STARTING_BUDGET', amount: 5_000_000 },
    { type: 'MATCH_INCOME', amount: 350_000 },
    { type: 'MATCH_REWARD', amount: 250_000 },
    { type: 'WAGES', amount: -200_000 },
    { type: 'TRAINING', amount: -50_000 },
  ]);
  assert.equal(s.opening, 5_000_000);
  assert.equal(s.income, 600_000);   // 350k + 250k, БЕЗ стартового
  assert.equal(s.expenses, 250_000); // 200k + 50k
  assert.equal(s.net, 350_000);      // income - expenses
});

test('пустой список — все нули', () => {
  const s = summarize([]);
  assert.deepEqual(s, { opening: 0, income: 0, expenses: 0, net: 0 });
});
