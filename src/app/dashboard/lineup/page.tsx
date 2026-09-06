import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { overall, type Player } from '@/lib/game/types';
import LineupEditor from '@/components/LineupEditor';

export default async function LineupPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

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
    <main className="min-h-screen bg-[#0a110c] text-[#e7f0ea]">
      <header className="border-b border-white/10 bg-[#0d160f]">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg grid place-items-center font-bold" style={{ background: club.primary_color, color: club.secondary_color }}>{club.short_name}</div>
            <h1 className="text-lg font-bold">{club.name}</h1>
          </div>
          <nav className="flex flex-wrap gap-1 text-sm justify-end">
            <Link href="/dashboard" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Состав</Link>
            <Link href="/dashboard/lineup" className="px-3 py-1.5 rounded-lg bg-white/10 text-white">Расстановка</Link>
            <Link href="/dashboard/tactics" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Тактика</Link>
            <Link href="/dashboard/match" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Матч</Link>
          </nav>
        </div>
      </header>

      <div className="max-w-4xl mx-auto px-4 py-6">
        <h2 className="text-sm uppercase tracking-wider text-[#8fb59d] mb-1">Расстановка состава</h2>
        <p className="text-xs text-[#8fb59d] mb-4">Выбери игрока из основы и запасного — они поменяются местами.</p>
        {error && <div className="mb-4 rounded-lg bg-red-500/15 border border-red-500/30 px-3 py-2 text-sm text-red-200">{error}</div>}
        <LineupEditor starters={starters} bench={bench} />
      </div>
    </main>
  );
}
