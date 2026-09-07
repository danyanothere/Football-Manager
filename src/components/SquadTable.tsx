'use client';

import { useState } from 'react';
import { overall, type Player } from '@/lib/game/types';
import PlayerProfileModal, { type PlayerStats } from './PlayerProfileModal';
import { PlayerIdentity, PositionBadge, Rating, MoneyValue } from './ui';

function StatusPill({ p }: { p: Player }) {
  if (p.is_injured) {
    const n = p.injury_matches_remaining ?? 0;
    return <span className="inline-flex items-center gap-1.5 text-xs text-[var(--red)]"><span className="w-1.5 h-1.5 rounded-full bg-[var(--red)]" />Травма{n ? ` · ${n}` : ''}</span>;
  }
  const fit = p.fitness ?? 100;
  const color = fit >= 85 ? 'var(--accent)' : fit >= 60 ? 'var(--amber)' : 'var(--red)';
  return <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"><span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} /><span className="tabular">{fit}%</span></span>;
}

export default function SquadTable({
  players, statsById,
}: { players: Player[]; statsById: Record<string, PlayerStats> }) {
  const [selected, setSelected] = useState<Player | null>(null);

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="text-left border-b border-[var(--border)]">
              <th className="eyebrow font-semibold py-2.5 pl-2 pr-3">Игрок</th>
              <th className="eyebrow font-semibold py-2.5 px-3">Поз</th>
              <th className="eyebrow font-semibold py-2.5 px-3 text-center">Возраст</th>
              <th className="eyebrow font-semibold py-2.5 px-3 text-center">OVR</th>
              <th className="eyebrow font-semibold py-2.5 px-3">Статус</th>
              <th className="eyebrow font-semibold py-2.5 px-3 text-right pr-2">Стоимость</th>
            </tr>
          </thead>
          <tbody>
            {players.map((p) => (
              <tr key={p.id} onClick={() => setSelected(p)}
                className="data-row border-b border-[var(--border)] cursor-pointer">
                <td className="py-2.5 pl-2 pr-3">
                  <PlayerIdentity name={`${p.first_name} ${p.last_name}`} position={p.position} sub={`${p.age} лет`} />
                </td>
                <td className="py-2.5 px-3"><PositionBadge position={p.primary_position ?? p.position} /></td>
                <td className="py-2.5 px-3 text-center tabular text-[var(--text-secondary)]">{p.age}</td>
                <td className="py-2.5 px-3"><div className="flex justify-center"><Rating value={overall(p)} /></div></td>
                <td className="py-2.5 px-3"><StatusPill p={p} /></td>
                <td className="py-2.5 px-3 text-right pr-2 tabular text-[var(--text-secondary)]"><MoneyValue value={p.market_value} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected && (
        <PlayerProfileModal player={selected} stats={statsById[selected.id] ?? null} onClose={() => setSelected(null)} />
      )}
    </>
  );
}
