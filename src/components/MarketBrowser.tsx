'use client';

import { useMemo, useState } from 'react';
import { Search, ArrowUpDown } from 'lucide-react';
import { buyPlayer } from '@/app/dashboard/market/actions';
import { PlayerIdentity, PositionBadge, Rating, MoneyValue } from './ui';
import PlayerProfileModal from './PlayerProfileModal';
import { POSITION_GROUPS } from '@/lib/game/positions';
import type { PositionType, Player } from '@/lib/game/types';

export type MarketRow = { id: string; name: string; age: number; position: PositionType; detail: string; ovr: number; price: number; full: Player };

type Sort = 'price_desc' | 'price_asc' | 'ovr_desc' | 'ovr_asc' | 'age_asc';

export default function MarketBrowser({ agents, budget }: { agents: MarketRow[]; budget: number }) {
  const [q, setQ] = useState('');
  const [pos, setPos] = useState<string>('ALL');
  const [selected, setSelected] = useState<Player | null>(null);
  const [maxPrice, setMaxPrice] = useState<number | ''>('');
  const [minOvr, setMinOvr] = useState<number | ''>('');
  const [affordable, setAffordable] = useState(false);
  const [sort, setSort] = useState<Sort>('price_asc');

  const rows = useMemo(() => {
    let r = agents.slice();
    if (q.trim()) { const s = q.toLowerCase(); r = r.filter((p) => p.name.toLowerCase().includes(s)); }
    if (pos !== 'ALL') r = r.filter((p) => p.detail === pos);
    if (maxPrice !== '') r = r.filter((p) => p.price <= Number(maxPrice));
    if (minOvr !== '') r = r.filter((p) => p.ovr >= Number(minOvr));
    if (affordable) r = r.filter((p) => p.price <= budget);
    r.sort((a, b) =>
      sort === 'price_desc' ? b.price - a.price :
      sort === 'price_asc' ? a.price - b.price :
      sort === 'ovr_desc' ? b.ovr - a.ovr :
      sort === 'ovr_asc' ? a.ovr - b.ovr :
      a.age - b.age);
    return r.slice(0, 120);
  }, [agents, q, pos, maxPrice, minOvr, affordable, sort, budget]);

  const ctrl = 'rounded-[var(--radius-sm)] bg-[var(--surface-2)] border border-[var(--border)] px-3 h-9 text-sm outline-none focus:border-[var(--accent)]';

  return (
    <div>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative flex-1 min-w-[180px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск игрока…"
            className={`${ctrl} w-full pl-8`} />
        </div>
        <select value={pos} onChange={(e) => setPos(e.target.value)} className={ctrl}>
          <option value="ALL">Все позиции</option>
          {POSITION_GROUPS.map((g) => (
            <optgroup key={g.group} label={g.label}>
              {g.positions.map((p) => <option key={p} value={p}>{p}</option>)}
            </optgroup>
          ))}
        </select>
        <input value={maxPrice} onChange={(e) => setMaxPrice(e.target.value === '' ? '' : Number(e.target.value))}
          type="number" min={0} step={500000} placeholder="Макс. цена €" className={`${ctrl} w-[150px]`} />
        <input value={minOvr} onChange={(e) => setMinOvr(e.target.value === '' ? '' : Number(e.target.value))}
          type="number" min={0} max={99} placeholder="Мин. OVR" className={`${ctrl} w-[120px]`} />
        <div className="flex items-center gap-1.5">
          <ArrowUpDown size={15} className="text-[var(--text-muted)]" />
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={ctrl}>
            <option value="price_asc">Сначала дешёвые</option>
            <option value="price_desc">Сначала дорогие</option>
            <option value="ovr_desc">Выше рейтинг</option>
            <option value="ovr_asc">Ниже рейтинг</option>
            <option value="age_asc">Моложе</option>
          </select>
        </div>
        <button onClick={() => setAffordable((v) => !v)}
          className={`btn btn-sm ${affordable ? 'btn-primary' : 'btn-secondary'}`}>
          Только доступные
        </button>
      </div>

      {/* Table */}
      {rows.length === 0 ? (
        <p className="text-[var(--text-muted)] text-sm py-8 text-center">Нет игроков под эти фильтры.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="text-left border-b border-[var(--border)]">
                <th className="eyebrow font-semibold py-2.5 pl-2 pr-3">Игрок</th>
                <th className="eyebrow font-semibold py-2.5 px-3">Поз</th>
                <th className="eyebrow font-semibold py-2.5 px-3 text-center">Возр</th>
                <th className="eyebrow font-semibold py-2.5 px-3 text-center">OVR</th>
                <th className="eyebrow font-semibold py-2.5 px-3 text-right">Цена</th>
                <th className="eyebrow font-semibold py-2.5 px-3 text-right pr-2"></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const afford = p.price <= budget;
                return (
                  <tr key={p.id} onClick={() => setSelected(p.full)}
                    className="data-row border-b border-[var(--border)] cursor-pointer">
                    <td className="py-2.5 pl-2 pr-3"><PlayerIdentity name={p.name} position={p.position} sub={`${p.age} лет`} /></td>
                    <td className="py-2.5 px-3"><PositionBadge position={p.detail} /></td>
                    <td className="py-2.5 px-3 text-center tabular text-[var(--text-secondary)]">{p.age}</td>
                    <td className="py-2.5 px-3"><div className="flex justify-center"><Rating value={p.ovr} size="sm" /></div></td>
                    <td className="py-2.5 px-3 text-right tabular">{<MoneyValue value={p.price} />}</td>
                    <td className="py-2.5 px-3 text-right pr-2" onClick={(e) => e.stopPropagation()}>
                      {afford ? (
                        <form action={buyPlayer}>
                          <input type="hidden" name="player_id" value={p.id} />
                          <button className="btn btn-primary btn-sm">Купить</button>
                        </form>
                      ) : (
                        <span className="text-xs text-[var(--text-muted)]">Недостаточно средств</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {selected && <PlayerProfileModal player={selected} stats={null} onClose={() => setSelected(null)} />}
    </div>
  );
}
