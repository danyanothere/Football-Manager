import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { overall, type Player } from '@/lib/game/types';
import { trainPlayer } from './actions';
import { trainCost } from '@/lib/game/training';
import { PageHeader, PlayerIdentity, Rating, formatMoney } from '@/components/ui';

const ATTR_LABEL: Record<string, string> = {
  pace: 'Скорость', shooting: 'Удар', passing: 'Пас', dribbling: 'Дриблинг',
  defending: 'Отбор', physical: 'Физика', goalkeeping: 'Вратарь',
};
const ATTR_SHORT: Record<string, string> = {
  pace: 'PAC', shooting: 'SHO', passing: 'PAS', dribbling: 'DRI',
  defending: 'DEF', physical: 'PHY', goalkeeping: 'GK',
};
const money = formatMoney;

export default async function TrainingPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  const { data: squadRaw } = await supabase.from('players').select('*').eq('club_id', club.id);
  const order = { GK: 0, DEF: 1, MID: 2, FWD: 3 } as const;
  const squad = ((squadRaw ?? []) as Player[]).sort((a, b) => order[a.position] - order[b.position] || overall(b) - overall(a));

  const attrs = ['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical', 'goalkeeping'] as const;

  return (
    <div className="app-content">
      <PageHeader title="Тренировки" subtitle="Прокачивай характеристику на +1 — цена растёт с уровнем"
        right={<div className="text-right"><div className="eyebrow">Бюджет</div><div className="stat-num text-lg text-[var(--accent)]">{money(club.budget)}</div></div>} />
      <div>
        {error && <div className="mb-4 rounded-lg bg-red-500/15 border border-red-500/30 px-3 py-2 text-sm text-red-200">{error}</div>}

        <div className="divide-y divide-[var(--border)]">
          {squad.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-4 py-3.5">
              <div className="w-[200px] shrink-0"><PlayerIdentity name={`${p.first_name} ${p.last_name}`} position={p.position} sub={`${p.age} лет`} /></div>
              <Rating value={overall(p)} size="sm" />
              <div className="flex-1 flex flex-wrap gap-1.5">
                {attrs.filter((a) => a !== 'goalkeeping' || p.position === 'GK').map((a) => (
                  <span key={a} className="inline-flex items-center gap-1 rounded-md bg-[var(--surface-2)] px-2 py-1 text-[11px]">
                    <span className="text-[var(--text-muted)] font-semibold">{ATTR_SHORT[a]}</span>
                    <span className="tabular font-semibold">{p[a]}</span>
                  </span>
                ))}
              </div>
              <form action={trainPlayer} className="flex items-center gap-2">
                <input type="hidden" name="player_id" value={p.id} />
                <select name="attribute" defaultValue={p.position === 'GK' ? 'goalkeeping' : 'shooting'}
                  className="rounded-[var(--radius-sm)] bg-[var(--surface-2)] border border-[var(--border)] px-2.5 h-9 text-xs outline-none focus:border-[var(--accent)]">
                  {attrs.filter((a) => a !== 'goalkeeping' || p.position === 'GK').map((a) => (
                    <option key={a} value={a}>{ATTR_LABEL[a]} · {money(trainCost(p[a]))}</option>
                  ))}
                </select>
                <button className="btn btn-secondary btn-sm hover:!bg-[var(--accent)] hover:!text-[var(--accent-ink)] hover:!border-transparent">Тренировать</button>
              </form>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
