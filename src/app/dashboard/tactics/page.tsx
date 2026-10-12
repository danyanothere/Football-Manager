import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ensureLineup } from '@/lib/game/league';
import TeamSetup, { type Formation, type PL } from '@/components/TeamSetup';
import { overall, type Player, type PositionType, type TacticStyle } from '@/lib/game/types';
import { positionGroup } from '@/lib/game/positions';

type LineRow = { slot: string | null; is_starter: boolean; players: Player };

// Расставить стартеров по слотам схемы (по группе позиции) — для начального состояния.
const GRP: Record<string, PositionType> = {
  GK: 'GK', LB: 'DEF', LCB: 'DEF', CB: 'DEF', RCB: 'DEF', RB: 'DEF', LWB: 'DEF', RWB: 'DEF',
  CDM: 'MID', LCM: 'MID', CM: 'MID', RCM: 'MID', CAM: 'MID', LM: 'MID', RM: 'MID',
  LW: 'FWD', RW: 'FWD', LST: 'FWD', ST: 'FWD', RST: 'FWD', CF: 'FWD',
};

export default async function TacticsPage() {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  await ensureLineup(createAdminClient(), club.id);

  const [{ data: formations }, { data: tactics }, { data: lineup }, { data: allPlayers }] = await Promise.all([
    supabase.from('formations').select('*').order('id'),
    supabase.from('tactics').select('*').eq('club_id', club.id).maybeSingle(),
    supabase.from('lineup_slots').select('slot, is_starter, players(*)').eq('club_id', club.id),
    supabase.from('players').select('*').eq('club_id', club.id),
  ]);

  const label = (p: Player) => p.position === 'GK' ? 'GK'
    : (((p.first_name?.[0] ?? '') + (p.last_name?.[0] ?? '')).toUpperCase() || (p.first_name?.[0] ?? '?').toUpperCase());

  const players: PL[] = ((allPlayers ?? []) as Player[]).map((p) => ({
    id: p.id, name: (p.last_name || p.first_name || '').trim(), label: label(p),
    position: p.primary_position ?? p.position, ovr: overall(p),
    fitness: (p as unknown as { fitness?: number }).fitness ?? 100,
    is_injured: (p as unknown as { is_injured?: boolean }).is_injured ?? false,
  }));
  const byId = new Map(players.map((p) => [p.id, p]));

  const rows = (lineup ?? []) as unknown as LineRow[];
  const starterIds = rows.filter((r) => r.is_starter).map((r) => r.players.id);
  const benchIds = rows.filter((r) => !r.is_starter).map((r) => r.players.id);

  const formationId = tactics?.formation_id ?? '4-4-2';
  const formation = (formations ?? []).find((f) => f.id === formationId) ?? (formations ?? [])[0];
  const slots: { slot: string; pos?: PositionType }[] = formation?.slots ?? [];

  // Начальная расстановка: слот → игрок (best-fit по позиции)
  const initialAssignment: Record<string, string> = {};
  const used = new Set<string>();
  for (const s of slots) {
    const need = s.pos ?? GRP[s.slot];
    let pick = starterIds.find((id) => !used.has(id) && positionGroup(byId.get(id)?.position ?? 'CM') === need);
    if (!pick) pick = starterIds.find((id) => !used.has(id));
    if (pick) { used.add(pick); initialAssignment[s.slot] = pick; }
  }
  // Кто не попал в основу — на скамейку
  const bench = [...benchIds, ...starterIds.filter((id) => !used.has(id))];

  return (
    <div className="max-w-[1440px] mx-auto px-4 md:px-8 py-6 md:py-8">
      <h1 className="font-display text-3xl font-semibold mb-1">Тактика</h1>
      <p className="text-sm text-[var(--text-muted)] mb-5">Состав на матч, расстановка и установки — всё на одной странице.</p>
      <TeamSetup
        formations={(formations ?? []) as Formation[]}
        clubPrimary={club.primary_color}
        clubSecondary={club.secondary_color}
        initial={{
          formation_id: formationId,
          style: (tactics?.style ?? 'possession') as TacticStyle,
          defensive_line: tactics?.defensive_line ?? 50,
          tempo: tactics?.tempo ?? 50,
          aggression: tactics?.aggression ?? 50,
          custom_positions: (tactics?.custom_positions ?? {}) as Record<string, { x: number; y: number }>,
        }}
        players={players}
        initialAssignment={initialAssignment}
        initialBench={bench}
      />
    </div>
  );
}
