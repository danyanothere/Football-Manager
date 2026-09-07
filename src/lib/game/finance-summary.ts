// Чистый расчёт финансовой сводки. Стартовый капитал (STARTING_BUDGET) —
// это opening balance, а НЕ операционный доход сезона.
export type Tx = { type: string; amount: number };

export function summarize(txs: Tx[]) {
  const operating = txs.filter((t) => t.type !== 'STARTING_BUDGET');
  const opening = txs.filter((t) => t.type === 'STARTING_BUDGET').reduce((s, t) => s + Number(t.amount), 0);
  const income = operating.filter((t) => t.amount > 0).reduce((s, t) => s + Number(t.amount), 0);
  const expenses = operating.filter((t) => t.amount < 0).reduce((s, t) => s + Math.abs(Number(t.amount)), 0);
  return { opening, income, expenses, net: income - expenses };
}
