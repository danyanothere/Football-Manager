import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createClub } from './actions';
import { overall, type Player } from '@/lib/game/types';
import SquadTable from '@/components/SquadTable';
import ColorKitPicker from '@/components/ColorKitPicker';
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

  return (
    <div className="max-w-5xl mx-auto px-4 md:px-8 py-6 md:py-8">
      <div className="flex items-end justify-between mb-5">
        <div>
          <h1 className="font-display text-3xl font-semibold">Состав</h1>
          <p className="text-sm text-[var(--muted)]">{squad.length} игроков · нажми на игрока для профиля</p>
        </div>
      </div>
      <SquadTable players={squad} statsById={statsById} />
    </div>
  );
}
