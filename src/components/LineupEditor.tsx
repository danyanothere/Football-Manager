'use client';

import { useState } from 'react';
import { swapPlayers } from '@/app/dashboard/lineup/actions';

type LP = { id: string; name: string; position: string; ovr: number; slot: string | null };

const POS_COLOR: Record<string, string> = {
  GK: 'bg-amber-500/20 text-amber-300', DEF: 'bg-sky-500/20 text-sky-300',
  MID: 'bg-emerald-500/20 text-emerald-300', FWD: 'bg-rose-500/20 text-rose-300',
};

export default function LineupEditor({ starters, bench }: { starters: LP[]; bench: LP[] }) {
  const [outId, setOutId] = useState<string | null>(null);
  const [inId, setInId] = useState<string | null>(null);

  const Row = ({ p, selected, onClick, tag }: { p: LP; selected: boolean; onClick: () => void; tag?: string }) => (
    <button type="button" onClick={onClick}
      className={`w-full flex items-center gap-2 rounded-lg px-3 py-2 text-sm border text-left transition ${
        selected ? 'border-emerald-400 bg-emerald-500/15' : 'border-white/5 bg-[#12211a] hover:border-white/20'
      }`}>
      <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${POS_COLOR[p.position]}`}>{p.slot ?? p.position}</span>
      <span className="flex-1 truncate">{p.name}</span>
      {tag && <span className="text-[10px] text-[#8fb59d]">{tag}</span>}
      <span className="font-bold tabular-nums">{p.ovr}</span>
    </button>
  );

  return (
    <div className="grid md:grid-cols-2 gap-6">
      <section>
        <h2 className="text-sm uppercase tracking-wider text-[#8fb59d] mb-3">Основа · {starters.length}</h2>
        <div className="space-y-1.5">
          {starters.map((p) => <Row key={p.id} p={p} selected={outId === p.id} onClick={() => setOutId(p.id)} />)}
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm uppercase tracking-wider text-[#8fb59d]">Запас · {bench.length}</h2>
        </div>
        <div className="space-y-1.5">
          {bench.map((p) => <Row key={p.id} p={p} selected={inId === p.id} onClick={() => setInId(p.id)} />)}
        </div>
      </section>

      {/* Панель обмена */}
      <div className="md:col-span-2 sticky bottom-4">
        <form action={swapPlayers} className="flex items-center gap-3 bg-[#0d160f] border border-white/10 rounded-xl p-3">
          <input type="hidden" name="out_player_id" value={outId ?? ''} />
          <input type="hidden" name="in_player_id" value={inId ?? ''} />
          <span className="text-xs text-[#8fb59d] flex-1">
            {outId && inId ? 'Готово к обмену: основной ↔ запасной' : 'Выбери одного из основы и одного из запаса'}
          </span>
          <button disabled={!outId || !inId}
            className="rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-[#07120b] font-semibold px-5 py-2 text-sm">
            🔁 Поменять местами
          </button>
        </form>
      </div>
    </div>
  );
}
