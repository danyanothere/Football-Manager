import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getAdminUser } from '@/lib/game/finance';
import { PageHeader, StatStrip, MoneyValue, formatMoney } from '@/components/ui';
import { ArrowDownRight, ArrowUpRight, Wallet, ShieldCheck } from 'lucide-react';

const TX_LABEL: Record<string, string> = {
  STARTING_BUDGET: 'Стартовый бюджет', TRANSFER_BUY: 'Покупка игрока', TRANSFER_SELL: 'Продажа игрока',
  MATCH_REWARD: 'Награда за матч', SEASON_REWARD: 'Призовые сезона', SPONSOR: 'Спонсор',
  TRAINING: 'Тренировка', ADMIN_ADJUSTMENT: 'Корректировка (админ)',
};

export default async function FinancePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  const { data: txs } = await supabase
    .from('transactions').select('*').eq('club_id', club.id)
    .order('created_at', { ascending: false }).limit(300);
  const list = txs ?? [];

  const income = list.filter((t) => t.amount > 0).reduce((s, t) => s + Number(t.amount), 0);
  const expenses = list.filter((t) => t.amount < 0).reduce((s, t) => s + Math.abs(Number(t.amount)), 0);
  const net = income - expenses;
  const isAdmin = !!(await getAdminUser());

  return (
    <div className="app-content max-w-[860px]">
      <PageHeader title="Финансы" subtitle={club.name}
        right={isAdmin ? <Link href="/dashboard/admin" className="btn btn-secondary btn-sm"><ShieldCheck size={15} /> Управление балансом</Link> : undefined} />

      <StatStrip items={[
        { value: <MoneyValue value={club.budget} />, label: 'Баланс', accent: true },
        { value: <MoneyValue value={income} />, label: 'Доходы' },
        { value: <MoneyValue value={expenses} />, label: 'Расходы' },
        { value: <span className={net >= 0 ? 'text-[var(--accent)]' : 'text-[var(--red)]'}>{net >= 0 ? '+' : '−'}{formatMoney(Math.abs(net)).slice(1)}</span>, label: 'Чистый результат' },
      ]} />

      <h3 className="mb-2">История операций</h3>
      {list.length === 0 ? (
        <div className="flex flex-col items-center text-center py-16 px-6 rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)]">
          <Wallet size={30} className="text-[var(--text-muted)] mb-3" />
          <div className="font-semibold mb-1">Пока нет операций</div>
          <p className="text-sm text-[var(--text-muted)] max-w-xs">Играй матчи, покупай и продавай игроков — здесь появится история доходов и расходов.</p>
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
