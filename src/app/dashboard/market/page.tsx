import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { overall, type Player } from '@/lib/game/types';
import { sellPlayer } from './actions';
import { PageHeader, PositionBadge, Rating, MoneyValue, formatMoney } from '@/components/ui';
import MarketBrowser, { type MarketRow } from '@/components/MarketBrowser';

export default async function MarketPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;

  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  const budget = Number(club.budget);

  // Только поля, нужные таблице и карточке игрока (без служебных колонок).
  const COLS = 'id, club_id, first_name, last_name, age, position, primary_position, secondary_positions, preferred_slot, pace, shooting, passing, dribbling, defending, physical, goalkeeping, stamina, morale, fitness, form, is_injured, injury_matches_remaining, market_value, avatar_url';

  // Пул рынка: лучшие ДОСТУПНЫЕ (в пределах бюджета) + средний сегмент + топ-звёзды
  const [{ data: affordableRaw }, { data: midRaw }, { data: starsRaw }, { data: squadRaw }] = await Promise.all([
    supabase.from('players').select(COLS).is('club_id', null).lte('market_value', Math.max(budget, 500_000)).order('market_value', { ascending: false }).limit(220),
    supabase.from('players').select(COLS).is('club_id', null).gt('market_value', Math.max(budget, 500_000)).lte('market_value', Math.max(budget * 4, 20_000_000)).order('market_value', { ascending: true }).limit(120),
    supabase.from('players').select(COLS).is('club_id', null).order('market_value', { ascending: false }).limit(70),
    supabase.from('players').select(COLS).eq('club_id', club.id),
  ]);

  const seen = new Set<string>();
  const agents: MarketRow[] = [...(affordableRaw ?? []), ...(midRaw ?? []), ...(starsRaw ?? [])]
    .filter((p) => (seen.has(p.id) ? false : (seen.add(p.id), true)))
    .map((p) => {
      const pl = p as Player;
      return { id: pl.id, name: `${pl.first_name} ${pl.last_name}`, age: pl.age, position: pl.position, detail: pl.primary_position ?? pl.position, ovr: overall(pl), price: Number(pl.market_value), full: pl };
    });

  const order = { GK: 0, DEF: 1, MID: 2, FWD: 3 } as const;
  const squad = ((squadRaw ?? []) as Player[]).sort((a, b) => order[a.position] - order[b.position] || overall(b) - overall(a));

  return (
    <div className="app-content">
      <PageHeader title="Трансферный рынок" subtitle="Покупай и продавай игроков"
        right={<div className="text-right"><div className="eyebrow">Доступный бюджет</div><div className="stat-num text-lg text-[var(--accent)]">{formatMoney(budget)}</div></div>} />

      {error && <div className="mb-4 rounded-xl bg-red-500/15 border border-red-500/30 px-4 py-3 text-sm text-red-200">{error}</div>}

      <div className="grid lg:grid-cols-[1fr_340px] gap-8 items-start">
        <MarketBrowser agents={agents} budget={budget} />

        {/* Мой состав — продажа */}
        <aside>
          <h3 className="mb-1">Мой состав</h3>
          <p className="text-xs text-[var(--text-muted)] mb-3">Продажа за 90% стоимости</p>
          <div className="space-y-1 max-h-[72vh] overflow-y-auto pr-1">
            {squad.map((p) => (
              <div key={p.id} className="data-row flex items-center gap-2 rounded-lg px-2 py-2">
                <PositionBadge position={p.position} />
                <span className="flex-1 truncate text-sm">{p.first_name} {p.last_name}</span>
                <Rating value={overall(p)} size="sm" />
                <span className="tabular text-xs text-[var(--accent)] w-16 text-right"><MoneyValue value={Math.round(Number(p.market_value) * 0.9)} /></span>
                <form action={sellPlayer}>
                  <input type="hidden" name="player_id" value={p.id} />
                  <button className="btn btn-danger btn-sm px-2">Продать</button>
                </form>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
