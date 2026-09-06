import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import TacticsBoard, { type Formation, type Starter } from '@/components/TacticsBoard';
import type { PlayerStats } from '@/components/PlayerProfileModal';
import type { Player, PositionType, TacticStyle } from '@/lib/game/types';

export default async function TacticsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: club } = await supabase
    .from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  const [{ data: formations }, { data: tactics }, { data: lineup }] = await Promise.all([
    supabase.from('formations').select('*').order('id'),
    supabase.from('tactics').select('*').eq('club_id', club.id).maybeSingle(),
    supabase
      .from('lineup_slots')
      .select('slot, is_starter, players(id, first_name, last_name, position)')
      .eq('club_id', club.id)
      .eq('is_starter', true),
  ]);

  const starters: Starter[] = (lineup ?? []).map((l) => {
    // players приходит объектом (foreign relation)
    const p = l.players as unknown as { id: string; first_name: string; last_name: string; position: PositionType };
    return {
      player_id: p.id,
      name: p.last_name,
      label: (p.first_name[0] + p.last_name[0]).toUpperCase(),
      position: p.position,
    };
  });

  const initial = {
    formation_id: tactics?.formation_id ?? '4-4-2',
    style: (tactics?.style ?? 'possession') as TacticStyle,
    defensive_line: tactics?.defensive_line ?? 50,
    tempo: tactics?.tempo ?? 50,
    aggression: tactics?.aggression ?? 50,
    custom_positions: (tactics?.custom_positions ?? {}) as Record<string, { x: number; y: number }>,
  };

  // Полные данные игроков + статы для профиля по клику на поле
  const { data: allPlayers } = await supabase
    .from('players').select('*').eq('club_id', club.id);
  const playersById: Record<string, Player> = {};
  for (const p of (allPlayers ?? []) as Player[]) playersById[p.id] = p;

  const { data: statsRows } = await supabase
    .from('player_stats').select('*')
    .in('player_id', Object.keys(playersById));
  const statsById: Record<string, PlayerStats> = {};
  for (const r of statsRows ?? []) statsById[r.player_id] = r as PlayerStats;

  return (
    <main className="min-h-screen bg-[#0a110c] text-[#e7f0ea]">
      <header className="border-b border-white/10 bg-[#0d160f]">
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg grid place-items-center font-bold"
              style={{ background: club.primary_color, color: club.secondary_color }}>
              {club.short_name}
            </div>
            <h1 className="text-lg font-bold">{club.name}</h1>
          </div>
          <nav className="flex flex-wrap gap-1 text-sm justify-end">
            <Link href="/dashboard" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Состав</Link>
            <Link href="/dashboard/tactics" className="px-3 py-1.5 rounded-lg bg-white/10 text-white">Тактика</Link>
            <Link href="/dashboard/rules" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Замены</Link>
            <Link href="/dashboard/market" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Рынок</Link>
            <Link href="/dashboard/training" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Тренировки</Link>
            <Link href="/dashboard/match" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Матч</Link>
            <Link href="/dashboard/table" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Таблица</Link>
          </nav>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 py-6">
        <h2 className="text-sm uppercase tracking-wider text-[#8fb59d] mb-4">Тактическая доска</h2>
        <TacticsBoard
          formations={(formations ?? []) as Formation[]}
          starters={starters}
          clubPrimary={club.primary_color}
          clubSecondary={club.secondary_color}
          initial={initial}
          playersById={playersById}
          statsById={statsById}
        />
      </div>
    </main>
  );
}
