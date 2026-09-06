'use client';

import { useMemo, useState, useTransition } from 'react';
import Pitch from './Pitch';
import PlayerProfileModal, { type PlayerStats } from './PlayerProfileModal';
import { saveTactics } from '@/app/dashboard/tactics/actions';
import type { Player, PositionType, TacticStyle } from '@/lib/game/types';

type FormationSlot = { slot: string; x: number; y: number; pos?: PositionType };
export type Formation = { id: string; name: string; slots: FormationSlot[] };
export type Starter = { player_id: string; name: string; label: string; position: PositionType };

const SLOT_POSITION: Record<string, PositionType> = {
  GK: 'GK',
  LB: 'DEF', LCB: 'DEF', CB: 'DEF', RCB: 'DEF', RB: 'DEF', LWB: 'DEF', RWB: 'DEF',
  CDM: 'MID', LCM: 'MID', CM: 'MID', RCM: 'MID', CAM: 'MID', LM: 'MID', RM: 'MID',
  LW: 'FWD', RW: 'FWD', LST: 'FWD', ST: 'FWD', RST: 'FWD', CF: 'FWD',
};

const STYLES: { value: TacticStyle; label: string; desc: string }[] = [
  { value: 'possession', label: 'Владение', desc: 'Контроль мяча, короткий пас' },
  { value: 'quick_attack', label: 'Быстрая атака', desc: 'Контратаки, вертикаль' },
  { value: 'long_ball', label: 'Длинный пас', desc: 'Забросы на нападающих' },
  { value: 'high_press', label: 'Прессинг', desc: 'Высокий отбор' },
  { value: 'park_the_bus', label: 'От обороны', desc: 'Закрытый футбол' },
];

export default function TacticsBoard({
  formations,
  starters,
  clubPrimary,
  clubSecondary,
  initial,
  playersById,
  statsById,
}: {
  formations: Formation[];
  starters: Starter[];
  clubPrimary: string;
  clubSecondary: string;
  initial: {
    formation_id: string;
    style: TacticStyle;
    defensive_line: number;
    tempo: number;
    aggression: number;
    custom_positions?: Record<string, { x: number; y: number }>;
  };
  playersById: Record<string, Player>;
  statsById: Record<string, PlayerStats>;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [formationId, setFormationId] = useState(initial.formation_id);
  const [style, setStyle] = useState<TacticStyle>(initial.style);
  const [defLine, setDefLine] = useState(initial.defensive_line);
  const [tempo, setTempo] = useState(initial.tempo);
  const [aggr, setAggr] = useState(initial.aggression);
  const [customPos, setCustomPos] = useState<Record<string, { x: number; y: number }>>(initial.custom_positions ?? {});
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);

  const formation = formations.find((f) => f.id === formationId) ?? formations[0];

  // Локально расставляем стартеров по слотам выбранной схемы (по позиции)
  const positioned = useMemo(() => {
    const used = new Set<string>();
    const pool = [...starters];
    return formation.slots.map((s) => {
      const need = s.pos ?? SLOT_POSITION[s.slot];
      let idx = pool.findIndex((p) => !used.has(p.player_id) && p.position === need);
      if (idx === -1) idx = pool.findIndex((p) => !used.has(p.player_id));
      const p = idx >= 0 ? pool[idx] : undefined;
      if (p) used.add(p.player_id);
      const pid = p?.player_id;
      const custom = customPos[s.slot];
      return {
        id: s.slot,
        x: custom?.x ?? s.x, y: custom?.y ?? s.y,
        label: p?.label ?? '',
        name: p?.name ?? '',
        color: clubPrimary,
        textColor: clubSecondary,
        onClick: pid ? () => setSelectedId(pid) : undefined,
      };
    });
  }, [formation, starters, clubPrimary, clubSecondary, customPos]);

  const selectedPlayer = selectedId ? playersById[selectedId] : null;

  function moveSlot(slot: string, x: number, y: number) {
    setCustomPos((prev) => ({ ...prev, [slot]: { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 } }));
  }

  function onSave() {
    const fd = new FormData();
    fd.set('formation_id', formationId);
    fd.set('style', style);
    fd.set('defensive_line', String(defLine));
    fd.set('tempo', String(tempo));
    fd.set('aggression', String(aggr));
    fd.set('custom_positions', JSON.stringify(customPos));
    start(async () => {
      await saveTactics(fd);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    });
  }

  return (
    <div className="grid lg:grid-cols-[1.4fr_1fr] gap-6">
      {selectedPlayer && (
        <PlayerProfileModal
          player={selectedPlayer}
          stats={statsById[selectedPlayer.id] ?? null}
          onClose={() => setSelectedId(null)}
        />
      )}

      {/* Поле */}
      <div>
        <Pitch players={positioned} onMove={moveSlot} />
        <div className="flex items-center justify-between mt-2 gap-2">
          <p className="text-xs text-[#8fb59d]">
            🖐️ Перетаскивай игроков по полю — своя расстановка.
          </p>
          {Object.keys(customPos).length > 0 && (
            <button onClick={() => setCustomPos({})}
              className="text-xs text-[#8fb59d] hover:text-white border border-white/10 rounded-lg px-2 py-1 shrink-0">
              Сбросить
            </button>
          )}
        </div>
        <p className="text-xs text-[#8fb59d] mt-1 text-center">
          Схема <b className="text-white">{formation.name}</b> · стиль{' '}
          <b className="text-white">{STYLES.find((s) => s.value === style)?.label}</b>.
          После перерыва команда меняется сторонами.
        </p>
      </div>

      {/* Панель управления */}
      <div className="space-y-5">
        {/* Схема */}
        <section>
          <h3 className="text-xs uppercase tracking-wider text-[#8fb59d] mb-2">Схема · {formations.length}</h3>
          <div className="grid grid-cols-2 gap-1.5 max-h-64 overflow-y-auto pr-1">
            {formations.map((f) => (
              <button key={f.id} onClick={() => setFormationId(f.id)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold border transition text-left ${
                  f.id === formationId
                    ? 'bg-emerald-500 text-[#07120b] border-emerald-400'
                    : 'bg-[#12211a] text-[#e7f0ea] border-white/10 hover:border-emerald-500/50'
                }`}>
                {f.name}
              </button>
            ))}
          </div>
        </section>

        {/* Стиль */}
        <section>
          <h3 className="text-xs uppercase tracking-wider text-[#8fb59d] mb-2">Стиль игры</h3>
          <div className="space-y-1.5">
            {STYLES.map((s) => (
              <button key={s.value} onClick={() => setStyle(s.value)}
                className={`w-full text-left rounded-lg px-3 py-2 border transition ${
                  s.value === style
                    ? 'bg-emerald-500/15 border-emerald-500/50'
                    : 'bg-[#12211a] border-white/10 hover:border-emerald-500/30'
                }`}>
                <div className="text-sm font-semibold">{s.label}</div>
                <div className="text-xs text-[#8fb59d]">{s.desc}</div>
              </button>
            ))}
          </div>
        </section>

        {/* Ползунки */}
        <section className="space-y-3">
          <h3 className="text-xs uppercase tracking-wider text-[#8fb59d]">Настройки</h3>
          <Slider label="Линия обороны" hint={['низкая', 'высокая']} value={defLine} onChange={setDefLine} />
          <Slider label="Темп" hint={['медленно', 'быстро']} value={tempo} onChange={setTempo} />
          <Slider label="Агрессия в отборе" hint={['мягко', 'жёстко']} value={aggr} onChange={setAggr} />
        </section>

        <button onClick={onSave} disabled={pending}
          className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-[#07120b] font-semibold py-2.5 text-sm transition">
          {pending ? 'Сохраняю…' : saved ? 'Сохранено ✓' : 'Сохранить тактику'}
        </button>
      </div>
    </div>
  );
}

function Slider({
  label, hint, value, onChange,
}: {
  label: string; hint: [string, string]; value: number; onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="flex justify-between text-xs mb-1">
        <span className="text-[#e7f0ea]">{label}</span>
        <span className="text-[#8fb59d] tabular-nums">{value}</span>
      </div>
      <input type="range" min={0} max={100} value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-emerald-500" />
      <div className="flex justify-between text-[10px] text-[#8fb59d]">
        <span>{hint[0]}</span><span>{hint[1]}</span>
      </div>
    </div>
  );
}
