import { redirect } from 'next/navigation';
import { createAdminClient } from '@/lib/supabase/admin';
import { getAdminUser } from '@/lib/game/finance';
import { PageHeader, formatMoney, ClubBadge } from '@/components/ui';
import { adjustFunds } from './actions';

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { error, ok } = await searchParams;
  const admin = await getAdminUser();
  if (!admin) redirect('/dashboard'); // защита на сервере

  const db = createAdminClient();
  const { data: clubs } = await db.from('clubs').select('id, name, short_name, primary_color, secondary_color, budget, is_bot').order('is_bot').order('name');

  const input = 'w-full rounded-[var(--radius-sm)] bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2.5 text-sm outline-none focus:border-[var(--accent)]';
  const label = 'block text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5';

  return (
    <div className="app-content max-w-[720px]">
      <PageHeader title="Администрирование финансов" subtitle="Только для администратора" />

      {ok && <div className="mb-4 rounded-xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-4 py-3 text-sm text-[var(--accent)]">Баланс обновлён.</div>}
      {error && <div className="mb-4 rounded-xl bg-red-500/15 border border-red-500/30 px-4 py-3 text-sm text-red-200">{error}</div>}

      <form action={adjustFunds} className="bg-[var(--surface)] border border-[var(--border)] rounded-[var(--radius-md)] p-5 space-y-4">
        <div>
          <label className={label}>Клуб</label>
          <select name="club_id" className={input} required>
            {(clubs ?? []).map((c) => (
              <option key={c.id} value={c.id}>{c.name}{c.is_bot ? ' (бот)' : ''} — {formatMoney(c.budget)}</option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={label}>Сумма (€)</label>
            <input name="amount" type="number" min={0} step={10000} className={input} placeholder="1000000" required />
          </div>
          <div>
            <label className={label}>Действие</label>
            <select name="mode" className={input} defaultValue="add">
              <option value="add">+ Добавить</option>
              <option value="remove">− Убрать</option>
              <option value="set">= Установить</option>
            </select>
          </div>
        </div>
        <div>
          <label className={label}>Причина</label>
          <input name="reason" className={input} placeholder="Тестовое пополнение" />
        </div>
        <button className="btn btn-primary w-full">Применить</button>
      </form>

      <h3 className="mt-8 mb-3">Балансы клубов</h3>
      <div className="divide-y divide-[var(--border)]">
        {(clubs ?? []).map((c) => (
          <div key={c.id} className="flex items-center gap-3 py-2.5">
            <ClubBadge short={c.short_name} primary={c.primary_color} secondary={c.secondary_color} size={28} />
            <span className="flex-1 text-sm">{c.name}{c.is_bot ? <span className="text-[var(--text-muted)]"> · бот</span> : ''}</span>
            <span className="stat-num tabular text-sm">{formatMoney(c.budget)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
