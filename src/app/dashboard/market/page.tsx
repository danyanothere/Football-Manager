import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { overall, type Player } from '@/lib/game/types';
import { buyPlayer, sellPlayer, ensureFreeAgents } from './actions';

const POS_LABEL: Record<string, string> = { GK: 'ВРТ', DEF: 'ЗАЩ', MID: 'ПЗЩ', FWD: 'НАП' };
const POS_COLOR: Record<string, string> = {
  GK: 'bg-amber-500/20 text-amber-300', DEF: 'bg-sky-500/20 text-sky-300',
  MID: 'bg-emerald-500/20 text-emerald-300', FWD: 'bg-rose-500/20 text-rose-300',
};
const money = (n: number) => '€' + Number(n).toLocaleString('ru-RU');

export default async function MarketPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  await ensureFreeAgents(24);

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  const [{ data: agentsRaw }, { data: squadRaw }] = await Promise.all([
    supabase.from('players').select('*').is('club_id', null).order('market_value', { ascending: false }).limit(40),
    supabase.from('players').select('*').eq('club_id', club.id),
  ]);
  const agents = (agentsRaw ?? []) as Player[];
  const order = { GK: 0, DEF: 1, MID: 2, FWD: 3 } as const;
  const squad = ((squadRaw ?? []) as Player[]).sort((a, b) => order[a.position] - order[b.position] || overall(b) - overall(a));

  return (
    <main className="min-h-screen bg-[#0a110c] text-[#e7f0ea]">
      <header className="border-b border-white/10 bg-[#0d160f]">
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg grid place-items-center font-bold" style={{ background: club.primary_color, color: club.secondary_color }}>{club.short_name}</div>
            <div>
              <h1 className="text-lg font-bold leading-tight">{club.name}</h1>
              <p className="text-xs text-emerald-400">Бюджет: {money(club.budget)}</p>
            </div>
          </div>
          <nav className="flex gap-1 text-sm flex-wrap">
            <Link href="/dashboard" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Состав</Link>
            <Link href="/dashboard/tactics" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Тактика</Link>
            <Link href="/dashboard/rules" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Замены</Link>
            <Link href="/dashboard/market" className="px-3 py-1.5 rounded-lg bg-white/10 text-white">Рынок</Link>
            <Link href="/dashboard/training" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Тренировки</Link>
            <Link href="/dashboard/match" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Матч</Link>
            <Link href="/dashboard/table" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Таблица</Link>
          </nav>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 py-6">
        {error && <div className="mb-4 rounded-lg bg-red-500/15 border border-red-500/30 px-3 py-2 text-sm text-red-200">{error}</div>}

        <div className="grid lg:grid-cols-2 gap-6">
          {/* Свободные агенты */}
          <section>
            <h2 className="text-sm uppercase tracking-wider text-[#8fb59d] mb-3">Трансферный рынок · {agents.length}</h2>
            <div className="space-y-1.5 max-h-[70vh] overflow-y-auto pr-1">
              {agents.map((p) => {
                const canAfford = Number(club.budget) >= Number(p.market_value);
                return (
                  <div key={p.id} className="flex items-center gap-2 rounded-lg bg-[#12211a] border border-white/5 px-3 py-2 text-sm">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${POS_COLOR[p.position]}`}>{POS_LABEL[p.position]}</span>
                    <span className="flex-1 truncate">{p.first_name} {p.last_name} <span className="text-[#8fb59d]">· {p.age}л</span></span>
                    <span className="font-bold tabular-nums w-8 text-center">{overall(p)}</span>
                    <span className="tabular-nums text-[#8fb59d] w-24 text-right">{money(p.market_value)}</span>
                    <form action={buyPlayer}>
                      <input type="hidden" name="player_id" value={p.id} />
                      <button disabled={!canAfford} className="rounded px-2 py-1 text-xs font-semibold bg-emerald-500 text-[#07120b] enabled:hover:bg-emerald-400 disabled:opacity-40">Купить</button>
                    </form>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Мой состав — продажа */}
          <section>
            <h2 className="text-sm uppercase tracking-wider text-[#8fb59d] mb-3">Мой состав · {squad.length} <span className="text-[10px] normal-case">(продажа за 90% стоимости)</span></h2>
            <div className="space-y-1.5 max-h-[70vh] overflow-y-auto pr-1">
              {squad.map((p) => (
                <div key={p.id} className="flex items-center gap-2 rounded-lg bg-[#12211a] border border-white/5 px-3 py-2 text-sm">
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${POS_COLOR[p.position]}`}>{POS_LABEL[p.position]}</span>
                  <span className="flex-1 truncate">{p.first_name} {p.last_name}</span>
                  <span className="font-bold tabular-nums w-8 text-center">{overall(p)}</span>
                  <span className="tabular-nums text-emerald-400/80 w-24 text-right">{money(Math.round(Number(p.market_value) * 0.9))}</span>
                  <form action={sellPlayer}>
                    <input type="hidden" name="player_id" value={p.id} />
                    <button className="rounded px-2 py-1 text-xs font-semibold border border-red-500/30 text-red-300 hover:bg-red-500/10">Продать</button>
                  </form>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
