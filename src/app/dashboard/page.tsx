import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { overall, type Player } from '@/lib/game/types';
import SquadTable from '@/components/SquadTable';
import ClubIdentityBuilder from '@/components/ClubIdentityBuilder';
import { PageHeader, StatStrip, MoneyValue, formatMoney } from '@/components/ui';
import type { PlayerStats } from '@/components/PlayerProfileModal';

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const { data: club } = await supabase
    .from('clubs')
    .select('*')
    .eq('owner_id', user.id)
    .maybeSingle();

  // --- Нет клуба: конструктор идентичности ---
  if (!club) {
    return (
      <div className="min-h-screen grid place-items-center px-4 py-10">
        <div className="w-full max-w-3xl">
          <div className="mb-7">
            <div className="eyebrow mb-2">Новый клуб</div>
            <h1 className="font-display text-3xl font-semibold mb-1">Создай свой футбольный клуб</h1>
            <p className="text-sm text-[var(--text-secondary)]">Придумай название, цвета и эмблему — и получи скромный стартовый состав из 20 игроков.</p>
          </div>
          {error && (
            <div className="mb-4 rounded-xl bg-red-500/15 border border-red-500/30 px-4 py-3 text-sm text-red-200">Ошибка: {error}</div>
          )}
          <ClubIdentityBuilder />
        </div>
      </div>
    );
  }

  // --- Есть клуб: показываем состав ---
  const { data: players } = await supabase
    .from('players')
    .select('*')
    .eq('club_id', club.id)
    .order('position');

  const squad = (players ?? []) as Player[];
  const order = { GK: 0, DEF: 1, MID: 2, FWD: 3 } as const;
  squad.sort((a, b) => order[a.position] - order[b.position] || overall(b) - overall(a));

  const { data: statsRows } = await supabase
    .from('player_stats')
    .select('*')
    .in('player_id', squad.map((p) => p.id));
  const statsById: Record<string, PlayerStats> = {};
  for (const r of statsRows ?? []) statsById[r.player_id] = r as PlayerStats;

  // Сводка
  const avgOvr = squad.length ? (squad.reduce((s, p) => s + overall(p), 0) / squad.length) : 0;
  const avgAge = squad.length ? (squad.reduce((s, p) => s + p.age, 0) / squad.length) : 0;
  const squadValue = squad.reduce((s, p) => s + Number(p.market_value), 0);

  return (
    <div className="app-content">
      <PageHeader
        title="Состав"
        subtitle={<>{squad.length} игроков · средний рейтинг <span className="text-[var(--text-secondary)] font-semibold">{avgOvr.toFixed(1)}</span></>}
        right={<div className="text-right"><div className="eyebrow">Бюджет</div><div className="stat-num text-lg text-[var(--accent)]">{formatMoney(club.budget)}</div></div>}
      />
      <StatStrip items={[
        { value: squad.length, label: 'Игроков' },
        { value: avgOvr.toFixed(1), label: 'Средний OVR', accent: true },
        { value: avgAge.toFixed(1), label: 'Средний возраст' },
        { value: <MoneyValue value={squadValue} />, label: 'Стоимость состава' },
      ]} />
      <SquadTable players={squad} statsById={statsById} />
    </div>
  );
}
