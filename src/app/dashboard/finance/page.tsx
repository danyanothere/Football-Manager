import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { getAdminUser } from '@/lib/game/finance';
import { PageHeader, StatStrip, MoneyValue, formatMoney } from '@/components/ui';
import { ArrowDownRight, ArrowUpRight, Wallet, ShieldCheck } from 'lucide-react';
import { summarize } from '@/lib/game/finance-summary';

const TX_LABEL: Record<string, string> = {
  STARTING_BUDGET: 'Стартовый капитал', TRANSFER_BUY: 'Покупка игрока', TRANSFER_SELL: 'Продажа игрока',
  MATCH_REWARD: 'Награда за матч', MATCH_INCOME: 'Доход с домашнего матча', WAGES: 'Содержание состава',
  SEASON_REWARD: 'Призовые сезона', SPONSOR: 'Спонсор', TRAINING: 'Тренировка', ADMIN_ADJUSTMENT: 'Корректировка (админ)',
};

// Категории для фильтра
const CATEGORY: Record<string, string> = {
  MATCH_REWARD: 'matches', MATCH_INCOME: 'matches', WAGES: 'team', TRANSFER_BUY: 'transfers',
  TRANSFER_SELL: 'transfers', TRAINING: 'training', SEASON_REWARD: 'prizes', SPONSOR: 'sponsor',
  STARTING_BUDGET: 'opening', ADMIN_ADJUSTMENT: 'admin',
};
const CAT_LABEL: Record<string, string> = {
  all: 'Все', matches: 'Матчи', transfers: 'Трансферы', training: 'Тренировки',
  team: 'Состав', prizes: 'Призовые', sponsor: 'Спонсор', admin: 'Админ',
};

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ flow?: string; cat?: string }> }) {
  const { flow = 'all', cat = 'all' } = await searchParams;
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  const { data: txs } = await supabase
    .from('transactions').select('*').eq('club_id', club.id)
    .order('created_at', { ascending: false }).limit(300);
  const all = txs ?? [];

  // Стартовый капитал — opening balance, НЕ операционный доход (чистая функция)
  const { opening, income, expenses, net } = summarize(all);
  const isAdmin = !!(await getAdminUser());

  // Фильтрация списка
  const list = all.filter((t) => {
    if (flow === 'income' && t.amount < 0) return false;
    if (flow === 'expense' && t.amount >= 0) return false;
    if (cat !== 'all' && (CATEGORY[t.type] ?? 'admin') !== cat) return false;
    return true;
  });

  const chip = (active: boolean) =>
    `px-3 h-8 rounded-[var(--radius-sm)] text-xs font-semibold transition inline-flex items-center ${active ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'bg-[var(--surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border)]'}`;
  const q = (f: string, c: string) => `/dashboard/finance?flow=${f}&cat=${c}`;
  const cats = ['all', 'matches', 'transfers', 'training', 'team', 'prizes', 'sponsor'];

  return (
    <div className="app-content max-w-[860px]">
      <PageHeader title="Финансы" subtitle={club.name}
        right={isAdmin ? <Link href="/dashboard/admin" className="btn btn-secondary btn-sm"><ShieldCheck size={15} /> Управление балансом</Link> : undefined} />

      <StatStrip items={[
        { value: <MoneyValue value={club.budget} />, label: 'Баланс', accent: true },
        { value: <MoneyValue value={income} />, label: 'Доходы сезона' },
        { value: <MoneyValue value={expenses} />, label: 'Расходы сезона' },
        { value: <span className={net >= 0 ? 'text-[var(--accent)]' : 'text-[var(--red)]'}>{net >= 0 ? '+' : '−'}{formatMoney(Math.abs(net)).slice(1)}</span>, label: 'Чистый поток' },
      ]} />

      {opening !== 0 && (
        <p className="text-xs text-[var(--text-muted)] -mt-2 mb-6">
          Стартовый капитал {formatMoney(opening)} — это начальный баланс клуба, в доходы сезона не входит.
        </p>
      )}

      {/* Фильтры */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex gap-1.5">
          {(['all', 'income', 'expense'] as const).map((f) => (
            <Link key={f} href={q(f, cat)} className={chip(flow === f)}>{f === 'all' ? 'Все' : f === 'income' ? 'Доходы' : 'Расходы'}</Link>
          ))}
        </div>
        <span className="w-px h-5 bg-[var(--border)] mx-1" />
        <div className="flex flex-wrap gap-1.5">
          {cats.map((c) => <Link key={c} href={q(flow, c)} className={chip(cat === c)}>{CAT_LABEL[c]}</Link>)}
        </div>
      </div>

      <h3 className="mb-2">История операций</h3>
      {list.length === 0 ? (
        <div className="flex flex-col items-center text-center py-16 px-6 rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)]">
          <Wallet size={30} className="text-[var(--text-muted)] mb-3" />
          <div className="font-semibold mb-1">Нет операций</div>
          <p className="text-sm text-[var(--text-muted)] max-w-xs">По выбранному фильтру ничего нет.</p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {list.map((t) => {
            const positive = t.amount >= 0;
            return (
              <div key={t.id} className="data-row flex items-center gap-3 py-3 px-2 rounded-lg">
                <span className="w-8 h-8 rounded-lg grid place-items-center shrink-0"
                  style={{ color: positive ? 'var(--accent)' : 'var(--red)', background: positive ? 'var(--accent-soft)' : 'color-mix(in srgb, var(--red) 12%, transparent)' }}>
                  {positive ? <ArrowUpRight size={16} /> : <ArrowDownRight size={16} />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium truncate">{t.description || TX_LABEL[t.type] || t.type}</div>
                  <div className="text-xs text-[var(--text-muted)]">{TX_LABEL[t.type] ?? t.type} · {new Date(t.created_at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
                </div>
                <div className={`stat-num tabular text-sm ${positive ? 'text-[var(--accent)]' : 'text-[var(--red)]'}`}>
                  {positive ? '+' : '−'}{formatMoney(Math.abs(t.amount))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
