import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { ensureLineup } from '@/lib/game/league';
import { overall, type Player } from '@/lib/game/types';
import LineupEditor from '@/components/LineupEditor';

export default async function LineupPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  await ensureLineup(createAdminClient(), club.id);

  const { data: rows } = await supabase
    .from('lineup_slots')
    .select('is_starter, slot, order_no, players(*)')
    .eq('club_id', club.id);

  const slotOrder = ['GK', 'RB', 'RCB', 'CB', 'LCB', 'LB', 'RWB', 'LWB', 'CDM', 'RCM', 'CM', 'LCM', 'RM', 'LM', 'CAM', 'RW', 'LW', 'RST', 'ST', 'LST', 'CF'];
  const all = (rows ?? []).map((r) => {
    const p = r.players as unknown as Player;
    return { id: p.id, name: `${p.first_name} ${p.last_name}`, position: p.position, ovr: overall(p), slot: r.slot, is_starter: r.is_starter };
  });
  const starters = all.filter((p) => p.is_starter)
    .sort((a, b) => slotOrder.indexOf(a.slot ?? '') - slotOrder.indexOf(b.slot ?? ''));
  const bench = all.filter((p) => !p.is_starter).sort((a, b) => b.ovr - a.ovr);

  return (
    <div className="max-w-4xl mx-auto px-4 md:px-8 py-6 md:py-8">
      <h1 className="font-display text-3xl font-semibold mb-1">Расстановка</h1>
      <p className="text-sm text-[var(--muted)] mb-5">Выбери игрока из основы и запасного — они поменяются местами.</p>
      {error && <div className="mb-4 rounded-xl bg-red-500/15 border border-red-500/30 px-4 py-3 text-sm text-red-200">{error}</div>}
      <LineupEditor starters={starters} bench={bench} />
    </div>
  );
}
