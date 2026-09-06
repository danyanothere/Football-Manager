'use client';

import { useState } from 'react';
import { overall, type Player } from '@/lib/game/types';
import PlayerProfileModal, { type PlayerStats } from './PlayerProfileModal';

const POS_LABEL: Record<string, string> = { GK: 'ВРТ', DEF: 'ЗАЩ', MID: 'ПЗЩ', FWD: 'НАП' };
const POS_COLOR: Record<string, string> = {
  GK: 'bg-amber-500/20 text-amber-300',
  DEF: 'bg-sky-500/20 text-sky-300',
  MID: 'bg-emerald-500/20 text-emerald-300',
  FWD: 'bg-rose-500/20 text-rose-300',
};

export default function SquadTable({
  players,
  statsById,
}: {
  players: Player[];
  statsById: Record<string, PlayerStats>;
}) {
  const [selected, setSelected] = useState<Player | null>(null);

  return (
    <>
      <div className="overflow-x-auto rounded-xl border border-white/10">
        <table className="w-full text-sm">
          <thead className="bg-[#12211a] text-[#8fb59d] text-xs uppercase">
            <tr>
              <th className="text-left px-3 py-2 font-medium">Игрок</th>
              <th className="px-3 py-2 font-medium">Поз</th>
              <th className="px-3 py-2 font-medium">Возр</th>
              <th className="px-3 py-2 font-medium">OVR</th>
              <th className="px-3 py-2 font-medium">Цена</th>
            </tr>
          </thead>
          <tbody>
            {players.map((p) => (
              <tr
                key={p.id}
                onClick={() => setSelected(p)}
                className="border-t border-white/5 hover:bg-white/5 cursor-pointer"
              >
                <td className="px-3 py-2">
                  {p.first_name} {p.last_name}
                  {p.is_injured && <span className="ml-2 text-[10px] text-red-300">травма</span>}
                </td>
                <td className="px-3 py-2 text-center">
                  <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold ${POS_COLOR[p.position]}`}>
                    {POS_LABEL[p.position]}
                  </span>
                </td>
                <td className="px-3 py-2 text-center tabular-nums text-[#8fb59d]">{p.age}</td>
                <td className="px-3 py-2 text-center tabular-nums font-bold">{overall(p)}</td>
                <td className="px-3 py-2 text-center tabular-nums text-[#8fb59d]">€{Number(p.market_value).toLocaleString('ru-RU')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected && (
        <PlayerProfileModal
          player={selected}
          stats={statsById[selected.id] ?? null}
          onClose={() => setSelected(null)}
        />
      )}
    </>
  );
}
