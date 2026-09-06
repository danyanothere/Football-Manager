import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { createClub } from './actions';
import { signOut } from '../login/actions';
import { overall, type Player } from '@/lib/game/types';
import SquadTable from '@/components/SquadTable';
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
      <main className="min-h-screen flex items-center justify-center bg-[#0a110c] text-[#e7f0ea] p-4">
        <div className="w-full max-w-md">
          <h1 className="text-2xl font-bold mb-1">Создай свой клуб</h1>
          <p className="text-sm text-[#8fb59d] mb-6">Мы сгенерируем стартовый состав из 18 игроков.</p>
          {error && (
            <div className="mb-4 rounded-lg bg-red-500/15 border border-red-500/30 px-3 py-2 text-sm text-red-200">
              Ошибка: {error}
            </div>
          )}
          <form action={createClub} className="space-y-3 bg-[#12211a] border border-white/10 rounded-xl p-5">
            <div>
              <label className="block text-xs text-[#8fb59d] mb-1">Название клуба</label>
              <input name="name" required className="w-full rounded-lg bg-[#0d160f] border border-white/10 px-3 py-2 text-sm outline-none focus:border-emerald-500" placeholder="Реал Двор" />
            </div>
            <div>
              <label className="block text-xs text-[#8fb59d] mb-1">Аббревиатура (до 4 букв)</label>
              <input name="short_name" required maxLength={4} className="w-full rounded-lg bg-[#0d160f] border border-white/10 px-3 py-2 text-sm outline-none focus:border-emerald-500 uppercase" placeholder="RD" />
            </div>
            <div className="flex gap-3">
              <div className="flex-1">
                <label className="block text-xs text-[#8fb59d] mb-1">Осн. цвет</label>
                <input name="primary_color" type="color" defaultValue="#e8eef2" className="w-full h-10 rounded-lg bg-[#0d160f] border border-white/10" />
              </div>
              <div className="flex-1">
                <label className="block text-xs text-[#8fb59d] mb-1">Доп. цвет</label>
                <input name="secondary_color" type="color" defaultValue="#d7263d" className="w-full h-10 rounded-lg bg-[#0d160f] border border-white/10" />
              </div>
            </div>
            <button className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#07120b] font-semibold py-2.5 text-sm transition">
              Основать клуб ⚽
            </button>
          </form>
        </div>
      </main>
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

  // Статистика игроков (может отсутствовать — тогда в профиле нули)
  const { data: statsRows } = await supabase
    .from('player_stats')
    .select('*')
    .in('player_id', squad.map((p) => p.id));
  const statsById: Record<string, PlayerStats> = {};
  for (const r of statsRows ?? []) statsById[r.player_id] = r as PlayerStats;

  return (
    <main className="min-h-screen bg-[#0a110c] text-[#e7f0ea]">
      <header className="border-b border-white/10 bg-[#0d160f]">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg grid place-items-center font-bold" style={{ background: club.primary_color, color: club.secondary_color }}>
              {club.short_name}
            </div>
            <div>
              <h1 className="text-lg font-bold leading-tight">{club.name}</h1>
              <p className="text-xs text-[#8fb59d]">Бюджет: €{Number(club.budget).toLocaleString('ru-RU')}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <nav className="flex flex-wrap gap-1 text-sm justify-end">
              <Link href="/dashboard" className="px-3 py-1.5 rounded-lg bg-white/10 text-white">Состав</Link>
              <Link href="/dashboard/lineup" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Расстановка</Link>
              <Link href="/dashboard/tactics" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Тактика</Link>
              <Link href="/dashboard/rules" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Замены</Link>
              <Link href="/dashboard/market" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Рынок</Link>
              <Link href="/dashboard/training" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Тренировки</Link>
              <Link href="/dashboard/match" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Матч</Link>
              <Link href="/dashboard/table" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Таблица</Link>
            </nav>
            <form action={signOut}>
              <button className="text-xs text-[#8fb59d] hover:text-white border border-white/10 rounded-lg px-3 py-1.5">Выйти</button>
            </form>
          </div>
        </div>
      </header>

      <div className="max-w-4xl mx-auto px-4 py-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm uppercase tracking-wider text-[#8fb59d]">Состав · {squad.length} игроков</h2>
          <span className="text-xs text-[#8fb59d]">Нажми на игрока — откроется профиль</span>
        </div>

        <SquadTable players={squad} statsById={statsById} />
      </div>
    </main>
  );
}
