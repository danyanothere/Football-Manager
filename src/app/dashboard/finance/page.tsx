import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { PageHeader, formatMoney } from '@/components/ui';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';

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
    .order('created_at', { ascending: false }).limit(50);

  return (
    <div className="app-content max-w-[820px]">
      <PageHeader title="Финансы" subtitle={club.name}
        right={<div className="text-right"><div className="eyebrow">Баланс</div><div className="stat-num text-2xl text-[var(--accent)]">{formatMoney(club.budget)}</div></div>} />

      <h3 className="mb-2">История операций</h3>
      {(!txs || txs.length === 0) ? (
        <p className="text-[var(--text-muted)] text-sm py-6">
          Пока нет операций. {' '}
          <span className="text-[var(--text-secondary)]">Играй матчи, продавай и покупай игроков — здесь появится история.</span>
        </p>
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {txs.map((t) => {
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
