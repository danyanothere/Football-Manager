'use client';

import { useMemo, useState, useTransition } from 'react';
import { CircleDot, Zap, Send, Flame, Shield, LayoutGrid, SlidersHorizontal, RotateCcw, Move, Check } from 'lucide-react';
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

const STYLES: { value: TacticStyle; label: string; desc: string; Icon: typeof Zap }[] = [
  { value: 'possession', label: 'Владение', desc: 'Контроль мяча и короткий пас', Icon: CircleDot },
  { value: 'quick_attack', label: 'Быстрая атака', desc: 'Контратаки и вертикаль', Icon: Zap },
  { value: 'long_ball', label: 'Длинный пас', desc: 'Забросы на нападающих', Icon: Send },
  { value: 'high_press', label: 'Прессинг', desc: 'Высокий агрессивный отбор', Icon: Flame },
  { value: 'park_the_bus', label: 'От обороны', desc: 'Закрытый оборонительный футбол', Icon: Shield },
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
  const [tab, setTab] = useState<'formation' | 'style' | 'instructions'>('formation');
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

  const styleLabel = STYLES.find((s) => s.value === style)?.label;

  return (
    <div className="grid lg:grid-cols-[1.7fr_1fr] gap-6 items-start">
      {selectedPlayer && (
        <PlayerProfileModal
          player={selectedPlayer}
          stats={statsById[selectedPlayer.id] ?? null}
          onClose={() => setSelectedId(null)}
        />
      )}

      {/* ЛЕВО: тактическая доска */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border)]">
          <div>
            <h2 className="text-[15px] font-semibold">Тактическая доска</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">Расстановка основы · вид сверху</p>
          </div>
          <span className="text-xs px-2.5 py-1 rounded-md bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text-secondary)] tabular">
            {formation.name} · {styleLabel}
          </span>
        </div>

        <div className="p-4">
          <Pitch players={positioned} onMove={moveSlot} />
        </div>

        {/* Utility bar */}
        <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-[var(--border)]">
          <span className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)]">
            <Move size={16} className="text-[var(--accent)]" />
            Перетаскивайте игроков для своей расстановки
          </span>
          <button onClick={() => setCustomPos({})} disabled={Object.keys(customPos).length === 0}
            className="btn btn-secondary btn-sm">
            <RotateCcw size={15} /> Сбросить
          </button>
        </div>
      </div>

      {/* ПРАВО: панели с вкладками */}
      <div className="space-y-4">
        <div className="flex gap-1 p-1 rounded-[var(--radius-sm)] bg-[var(--surface-2)] border border-[var(--border)]">
          {([['formation', 'Схема', LayoutGrid], ['style', 'Стиль', Flame], ['instructions', 'Установки', SlidersHorizontal]] as const).map(([key, label, Icon]) => (
            <button key={key} onClick={() => setTab(key)}
              className={`flex-1 flex items-center justify-center gap-1.5 h-9 rounded-[7px] text-[13px] font-semibold transition ${
                tab === key ? 'bg-[var(--surface-hover)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}>
              <Icon size={15} className={tab === key ? 'text-[var(--accent)]' : ''} /> {label}
            </button>
          ))}
        </div>

        {/* Схема */}
        {tab === 'formation' && (
        <section className="card p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[15px] font-semibold">Схема</h3>
            <span className="text-xs text-[var(--text-muted)] tabular">{formations.length} доступно</span>
          </div>
          <div className="grid grid-cols-2 gap-2 max-h-[360px] overflow-y-auto pr-1">
            {formations.map((f) => {
              const active = f.id === formationId;
              return (
                <button key={f.id} onClick={() => setFormationId(f.id)}
                  className={`flex items-center justify-between h-11 rounded-[var(--radius-sm)] px-3 text-[13px] font-semibold border text-left transition ${
                    active
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] border-[var(--border)] bg-[var(--surface-2)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
                  }`}
                  style={active ? { background: 'var(--accent-soft)', borderColor: 'var(--accent-border)' } : undefined}>
                  <span className="truncate">{f.name}</span>
                  {active && <Check size={15} className="text-[var(--accent)] shrink-0" />}
                </button>
              );
            })}
          </div>
        </section>
        )}

        {/* Стиль игры */}
        {tab === 'style' && (
        <section className="card p-4">
          <h3 className="text-[15px] font-semibold mb-3">Стиль игры</h3>
          <div className="space-y-2">
            {STYLES.map((s) => {
              const active = s.value === style;
              const Icon = s.Icon;
              return (
                <button key={s.value} onClick={() => setStyle(s.value)}
                  className={`w-full flex items-center gap-3 text-left rounded-[var(--radius-sm)] px-3 py-2.5 border transition ${
                    active
                      ? ''
                      : 'border-[var(--border)] bg-[var(--surface-2)] hover:bg-[var(--surface-hover)]'
                  }`}
                  style={active ? { background: 'var(--accent-soft)', borderColor: 'var(--accent-border)' } : undefined}>
                  <span className={`w-9 h-9 rounded-lg grid place-items-center shrink-0 ${active ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'}`}
                    style={{ background: active ? 'rgba(25,230,140,0.12)' : 'var(--surface-hover)' }}>
                    <Icon size={18} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{s.label}</span>
                    <span className="block text-xs text-[var(--text-muted)] truncate">{s.desc}</span>
                  </span>
                  {active && <Check size={16} className="text-[var(--accent)] ml-auto shrink-0" />}
                </button>
              );
            })}
          </div>
        </section>
        )}

        {/* Настройки */}
        {tab === 'instructions' && (
        <section className="card p-4">
          <h3 className="text-[15px] font-semibold mb-4">Установки команды</h3>
          <div className="space-y-5">
            <Slider label="Линия обороны" hint={['низкая', 'высокая']} value={defLine} onChange={setDefLine} />
            <Slider label="Темп" hint={['медленно', 'быстро']} value={tempo} onChange={setTempo} />
            <Slider label="Агрессия в отборе" hint={['мягко', 'жёстко']} value={aggr} onChange={setAggr} />
          </div>
        </section>
        )}

        <button onClick={onSave} disabled={pending} className="btn btn-primary w-full">
          {pending ? 'Сохраняю…' : saved ? <><Check size={16} /> Сохранено</> : 'Сохранить тактику'}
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
      <div className="flex justify-between items-baseline mb-2">
        <span className="text-[13px] font-medium text-[var(--text-primary)]">{label}</span>
        <span className="text-[13px] font-semibold text-[var(--accent)] tabular">{value}</span>
      </div>
      <input type="range" min={0} max={100} value={value}
        onChange={(e) => onChange(Number(e.target.value))} />
      <div className="flex justify-between text-[11px] text-[var(--text-muted)] mt-1.5">
        <span>{hint[0]}</span><span>{hint[1]}</span>
      </div>
    </div>
  );
}
