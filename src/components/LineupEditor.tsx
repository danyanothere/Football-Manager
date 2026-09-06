'use client';

import { useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { swapPlayers } from '@/app/dashboard/lineup/actions';
import { PositionBadge, Rating } from './ui';
import type { PositionType } from '@/lib/game/types';

type LP = { id: string; name: string; position: PositionType; ovr: number; slot: string | null };

export default function LineupEditor({ starters, bench }: { starters: LP[]; bench: LP[] }) {
  const [outId, setOutId] = useState<string | null>(null);
  const [inId, setInId] = useState<string | null>(null);

  const outP = starters.find((p) => p.id === outId) ?? null;
  const inP = bench.find((p) => p.id === inId) ?? null;

  const Row = ({ p, selected, onClick }: { p: LP; selected: boolean; onClick: () => void }) => (
    <button type="button" onClick={onClick}
      className={`w-full flex items-center gap-3 rounded-[var(--radius-sm)] px-3 py-2.5 text-sm text-left transition border ${
        selected
          ? 'border-[var(--accent-border)]'
          : 'border-transparent hover:bg-[var(--surface-hover)]'
      }`}
      style={selected ? { background: 'var(--accent-soft)' } : undefined}>
      <PositionBadge position={p.position} />
      <span className="flex-1 truncate font-medium">{p.name}</span>
      <Rating value={p.ovr} size="sm" />
    </button>
  );

  return (
    <>
      <div className="grid md:grid-cols-2 gap-8">
        <section>
          <div className="flex items-baseline justify-between mb-3">
            <h3>Основной состав</h3>
            <span className="text-sm text-[var(--text-muted)] tabular">{starters.length} / 11</span>
          </div>
          <div className="space-y-0.5">
            {starters.map((p) => <Row key={p.id} p={p} selected={outId === p.id} onClick={() => setOutId(outId === p.id ? null : p.id)} />)}
          </div>
        </section>

        <section>
          <div className="flex items-baseline justify-between mb-3">
            <h3>Запас</h3>
            <span className="text-sm text-[var(--text-muted)] tabular">{bench.length}</span>
          </div>
          <div className="space-y-0.5">
            {bench.length === 0
              ? <p className="text-sm text-[var(--text-muted)] py-4">Нет запасных игроков.</p>
              : bench.map((p) => <Row key={p.id} p={p} selected={inId === p.id} onClick={() => setInId(inId === p.id ? null : p.id)} />)}
          </div>
        </section>
      </div>

      {/* Контекстная панель обмена — только когда выбраны оба */}
      {outP && inP && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-6 z-40">
          <form action={swapPlayers}
            className="flex items-center gap-3 rounded-[var(--radius-md)] bg-[var(--surface-2)] border border-[var(--border-strong)] shadow-[0_10px_30px_rgba(0,0,0,.45)] pl-4 pr-3 py-2.5">
            <input type="hidden" name="out_player_id" value={outP.id} />
            <input type="hidden" name="in_player_id" value={inP.id} />
            <span className="text-sm font-medium">{outP.name}</span>
            <ArrowLeftRight size={16} className="text-[var(--accent)]" />
            <span className="text-sm font-medium">{inP.name}</span>
            <button className="btn btn-primary btn-sm ml-2">Поменять</button>
            <button type="button" onClick={() => { setOutId(null); setInId(null); }}
              className="btn btn-ghost btn-sm px-2">Отмена</button>
          </form>
        </div>
      )}
    </>
  );
}
