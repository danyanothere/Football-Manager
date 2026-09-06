import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createClub } from './actions';
import { overall, type Player } from '@/lib/game/types';
import SquadTable from '@/components/SquadTable';
import ColorKitPicker from '@/components/ColorKitPicker';
import { PageHeader, StatStrip, MoneyValue, formatMoney } from '@/components/ui';
import type { PlayerStats } from '@/components/PlayerProfileModal';

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: club } = await supabase
    .from('clubs')
    .select('*')
    .eq('owner_id', user.id)
    .maybeSingle();

  // --- Нет клуба: форма создания ---
  if (!club) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="w-full max-w-md">
          <h1 className="font-display text-3xl font-semibold mb-1">Создай свой клуб</h1>
          <p className="text-sm text-[var(--muted)] mb-6">Сгенерируем стартовый состав из 18 игроков.</p>
          {error && (
            <div className="mb-4 rounded-xl bg-red-500/15 border border-red-500/30 px-4 py-3 text-sm text-red-200">
              Ошибка: {error}
            </div>
          )}
          <form action={createClub} className="space-y-4 bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-5">
            <div>
              <label className="block text-[11px] uppercase tracking-wider text-[var(--muted)] mb-1.5">Название клуба</label>
              <input name="name" required className="w-full rounded-xl bg-[var(--bg)] border border-[var(--line)] px-4 py-2.5 text-sm outline-none focus:border-[var(--accent)]" placeholder="Реал Двор" />
            </div>
            <div>
              <label className="block text-[11px] uppercase tracking-wider text-[var(--muted)] mb-1.5">Аббревиатура (до 4 букв)</label>
              <input name="short_name" required maxLength={4} className="w-full rounded-xl bg-[var(--bg)] border border-[var(--line)] px-4 py-2.5 text-sm outline-none focus:border-[var(--accent)] uppercase" placeholder="RD" />
            </div>
            <ColorKitPicker />
            <button className="w-full rounded-xl bg-[var(--accent)] hover:brightness-110 text-[#06100b] font-semibold py-3 text-sm shadow-lg shadow-emerald-500/20">
              Основать клуб ⚽
            </button>
          </form>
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
