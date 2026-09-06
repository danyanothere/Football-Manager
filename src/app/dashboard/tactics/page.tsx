import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { ensureLineup } from '@/lib/game/league';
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

  await ensureLineup(createAdminClient(), club.id);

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
    const surname = (p.last_name || p.first_name || '').trim();
    const first = (p.first_name || surname || '?').trim();
    return {
      player_id: p.id,
      name: surname,
      label: ((first[0] ?? '') + (p.last_name?.[0] ?? '')).toUpperCase() || (first[0] ?? '?').toUpperCase(),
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
    <div className="max-w-5xl mx-auto px-4 md:px-8 py-6 md:py-8">
      <h1 className="font-display text-3xl font-semibold mb-5">Тактика</h1>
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
  );
}
