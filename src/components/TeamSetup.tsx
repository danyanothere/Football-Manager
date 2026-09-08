'use client';

import { useMemo, useState, useTransition } from 'react';
import { CircleDot, Zap, Send, Flame, Shield, LayoutGrid, SlidersHorizontal, RotateCcw, Move, Check, AlertTriangle, ArrowLeftRight } from 'lucide-react';
import Pitch from './Pitch';
import { PositionBadge } from './ui';
import { saveTeam } from '@/app/dashboard/tactics/actions';
import { positionGroup, slotCompatibility, SLOT_TO_POS } from '@/lib/game/positions';
import type { PositionType, TacticStyle } from '@/lib/game/types';

type FormationSlot = { slot: string; x: number; y: number; pos?: PositionType };
export type Formation = { id: string; name: string; slots: FormationSlot[] };
// position — ДЕТАЛЬНАЯ позиция игрока (CB/LB/CDM/…)
export type PL = { id: string; name: string; label: string; position: string; ovr: number; fitness: number; is_injured: boolean };

const SLOT_GROUP = SLOT_TO_POS;

const STYLES: { value: TacticStyle; label: string; desc: string; Icon: typeof Zap }[] = [
  { value: 'possession', label: 'Владение', desc: 'Контроль мяча и короткий пас', Icon: CircleDot },
  { value: 'quick_attack', label: 'Быстрая атака', desc: 'Контратаки и вертикаль', Icon: Zap },
  { value: 'long_ball', label: 'Длинный пас', desc: 'Забросы на нападающих', Icon: Send },
  { value: 'high_press', label: 'Прессинг', desc: 'Высокий агрессивный отбор', Icon: Flame },
  { value: 'park_the_bus', label: 'От обороны', desc: 'Закрытый оборонительный футбол', Icon: Shield },
];

// Лучшая расстановка набора игроков по слотам схемы (по группе позиции).
function assignByFit(ids: string[], slots: FormationSlot[], byId: Map<string, PL>): Record<string, string> {
  const used = new Set<string>();
  const out: Record<string, string> = {};
  for (const s of slots) {
    const need = s.pos ?? SLOT_GROUP[s.slot];
    let pick = ids.find((id) => !used.has(id) && positionGroup(byId.get(id)?.position ?? 'CM') === need);
    if (!pick) pick = ids.find((id) => !used.has(id));
    if (pick) { used.add(pick); out[s.slot] = pick; }
  }
  return out;
}

export default function TeamSetup({
  formations, clubPrimary, clubSecondary, initial, players, initialAssignment, initialBench,
}: {
  formations: Formation[]; clubPrimary: string; clubSecondary: string;
  initial: { formation_id: string; style: TacticStyle; defensive_line: number; tempo: number; aggression: number; custom_positions?: Record<string, { x: number; y: number }> };
  players: PL[]; initialAssignment: Record<string, string>; initialBench: string[];
}) {
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);

  const [formationId, setFormationId] = useState(initial.formation_id);
  const [style, setStyle] = useState<TacticStyle>(initial.style);
  const [defLine, setDefLine] = useState(initial.defensive_line);
  const [tempo, setTempo] = useState(initial.tempo);
  const [aggr, setAggr] = useState(initial.aggression);
  const [customPos, setCustomPos] = useState<Record<string, { x: number; y: number }>>(initial.custom_positions ?? {});
  const [assignment, setAssignment] = useState<Record<string, string>>(initialAssignment);
  const [bench, setBench] = useState<string[]>(initialBench);
  const [sel, setSel] = useState<{ type: 'slot'; slot: string } | { type: 'bench'; pid: string } | null>(null);
  const [tab, setTab] = useState<'formation' | 'style' | 'instructions'>('formation');
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const formation = formations.find((f) => f.id === formationId) ?? formations[0];

  function changeFormation(id: string) {
    const f = formations.find((x) => x.id === id) ?? formation;
    const xi = Object.values(assignment);
    setAssignment(assignByFit(xi, f.slots, byId));
    setCustomPos({});
    setFormationId(id);
    setSel(null);
  }

  // Обмен: игрок скамейки ↔ слот, либо два слота местами
  function benchIntoSlot(slot: string, pid: string) {
    const old = assignment[slot];
    setAssignment({ ...assignment, [slot]: pid });                 // без вложенного setState
    setBench([...bench.filter((x) => x !== pid), ...(old ? [old] : [])]);
  }
  function swapSlots(a: string, b: string) {
    setAssignment((prev) => ({ ...prev, [a]: prev[b], [b]: prev[a] }));
  }

  function clickSlot(slot: string) {
    setError(null);
    if (!sel) { setSel({ type: 'slot', slot }); return; }
    if (sel.type === 'slot') {
      if (sel.slot === slot) setSel(null);
      else { swapSlots(sel.slot, slot); setSel(null); }
    } else {
      benchIntoSlot(slot, sel.pid); setSel(null);
    }
  }
  function clickBench(pid: string) {
    setError(null);
    if (!sel) { setSel({ type: 'bench', pid }); return; }
    if (sel.type === 'bench') { setSel(sel.pid === pid ? null : { type: 'bench', pid }); }
    else { benchIntoSlot(sel.slot, pid); setSel(null); }
  }

  function moveSlot(slot: string, x: number, y: number) {
    setCustomPos((prev) => ({ ...prev, [slot]: { x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000 } }));
  }

  // Маркеры на поле
  const positioned = formation.slots.map((s) => {
    const pid = assignment[s.slot]; const p = pid ? byId.get(pid) : undefined;
    const grp = s.pos ?? SLOT_GROUP[s.slot];
    const isGkSlot = grp === 'GK';
    const compat = p ? slotCompatibility(s.slot, p.position) : null;
    const danger = compat?.tier === 'invalid';
    const warn = !danger && (compat?.tier === 'ok' || compat?.tier === 'bad');
    const custom = customPos[s.slot];
    return {
      id: s.slot, x: custom?.x ?? s.x, y: custom?.y ?? s.y,
      // В кружке — ДЕТАЛЬНАЯ позиция игрока (LB/CB/CM…), под кружком — фамилия
      label: p?.position ?? '—', name: p?.name ?? '', color: clubPrimary, textColor: clubSecondary,
      ovr: p?.ovr, gk: isGkSlot, warn, danger, glow: sel?.type === 'slot' && sel.slot === s.slot,
      onClick: () => clickSlot(s.slot),
    };
  });

  const warnings = positioned.filter((m) => m.warn).length;
  const gkOk = positioned.some((m) => m.gk && !m.danger);
  const styleLabel = STYLES.find((s) => s.value === style)?.label;

  function onSave() {
    setError(null);
    const fd = new FormData();
    fd.set('formation_id', formationId); fd.set('style', style);
    fd.set('defensive_line', String(defLine)); fd.set('tempo', String(tempo)); fd.set('aggression', String(aggr));
    fd.set('custom_positions', JSON.stringify(customPos));
    fd.set('assignment', JSON.stringify(assignment));
    fd.set('bench', JSON.stringify(bench));
    start(async () => {
      const res = await saveTeam(fd);
      if (res?.error) { setError(res.error); return; }
      setSaved(true); setTimeout(() => setSaved(false), 2000);
    });
  }

  const FitDot = ({ v }: { v: number }) => (
    <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: v < 55 ? 'var(--red)' : v < 75 ? '#f2b84b' : 'var(--accent)' }} />
  );

  return (
    <div className="grid lg:grid-cols-[minmax(0,1.7fr)_minmax(300px,0.85fr)] gap-5 items-start">
      {/* ЛЕВО: поле + скамейка */}
      <div className="space-y-4 min-w-0">
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border)]">
            <div>
              <h2 className="text-[15px] font-semibold">Состав на матч</h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">Тапни игрока и запасного, чтобы поменять · перетаскивай для расстановки</p>
            </div>
            <span className="text-xs px-2.5 py-1 rounded-md bg-[var(--surface-2)] border border-[var(--border)] text-[var(--text-secondary)] tabular">
              {formation.name} · {styleLabel}
            </span>
          </div>
          <div className="p-4"><div className="mx-auto max-w-[780px]"><Pitch players={positioned} onMove={moveSlot} /></div></div>
          <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-[var(--border)] flex-wrap">
            <span className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)]">
              {!gkOk ? <><AlertTriangle size={15} className="text-[var(--red)]" /> Поставьте вратаря на GK</>
                : warnings ? <><AlertTriangle size={15} className="text-[#f2b84b]" /> Не на своей позиции: {warnings}</>
                : <><Move size={16} className="text-[var(--accent)]" /> Состав в порядке</>}
            </span>
            <button onClick={() => setCustomPos({})} disabled={Object.keys(customPos).length === 0} className="btn btn-secondary btn-sm">
              <RotateCcw size={15} /> Сбросить позиции
            </button>
          </div>
          {/* Легенда: что значат кольца на игроках */}
          <div className="px-5 pb-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-full border-2 border-dashed" style={{ borderColor: '#f2b84b' }} /> не на своей позиции (−эффективность)</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-full border-2 border-dashed" style={{ borderColor: 'var(--red)' }} /> не вратарь на GK</span>
          </div>
        </div>

        {/* Скамейка */}
        <div className="card p-4">
          <div className="flex items-baseline justify-between mb-3">
            <h3 className="text-[15px] font-semibold">Запас</h3>
            <span className="text-xs text-[var(--text-muted)] tabular">{bench.length}</span>
          </div>
          {bench.length === 0 ? <p className="text-sm text-[var(--text-muted)] py-2">Нет запасных.</p> : (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {bench.map((pid) => {
                const p = byId.get(pid); if (!p) return null;
                const selected = sel?.type === 'bench' && sel.pid === pid;
                return (
                  <button key={pid} onClick={() => clickBench(pid)}
                    className={`shrink-0 w-[132px] flex flex-col gap-1.5 rounded-[var(--radius-sm)] border px-3 py-2.5 text-left transition ${selected ? 'border-[var(--accent-border)]' : 'border-[var(--border)] bg-[var(--surface-2)] hover:bg-[var(--surface-hover)]'}`}
                    style={selected ? { background: 'var(--accent-soft)' } : undefined}>
                    <div className="flex items-center justify-between">
                      <PositionBadge position={p.position} />
                      <span className="stat-num tabular text-xs">{p.ovr}</span>
                    </div>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <FitDot v={p.fitness} />
                      <span className="text-sm font-medium truncate">{p.name}</span>
                    </div>
                    {p.is_injured && <span className="text-[10px] text-[var(--red)]">травма</span>}
                  </button>
                );
              })}
            </div>
          )}
          {sel && (
            <div className="mt-3 flex items-center gap-2 text-xs text-[var(--text-muted)]">
              <ArrowLeftRight size={13} className="text-[var(--accent)]" />
              {sel.type === 'slot' ? 'Выбран игрок на поле — тапни запасного или другой слот' : 'Выбран запасной — тапни игрока на поле'}
              <button onClick={() => setSel(null)} className="ml-auto btn btn-ghost btn-sm px-2">Отмена</button>
            </div>
          )}
        </div>
      </div>

      {/* ПРАВО: схема / стиль / установки + сохранить */}
      <div className="space-y-4">
        <div className="flex gap-1 p-1 rounded-[var(--radius-sm)] bg-[var(--surface-2)] border border-[var(--border)]">
          {([['formation', 'Схема', LayoutGrid], ['style', 'Стиль', Flame], ['instructions', 'Установки', SlidersHorizontal]] as const).map(([key, label, Icon]) => (
            <button key={key} onClick={() => setTab(key)}
              className={`flex-1 flex items-center justify-center gap-1.5 h-9 rounded-[7px] text-[13px] font-semibold transition ${tab === key ? 'bg-[var(--surface-hover)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
              <Icon size={15} className={tab === key ? 'text-[var(--accent)]' : ''} /> {label}
            </button>
          ))}
        </div>

        {tab === 'formation' && (
          <section className="card p-4">
            <h3 className="text-[15px] font-semibold mb-3">Схема</h3>
            <div className="grid grid-cols-2 gap-2 max-h-[360px] overflow-y-auto pr-1">
              {formations.map((f) => {
                const active = f.id === formationId;
                return (
                  <button key={f.id} onClick={() => changeFormation(f.id)}
                    className={`flex items-center justify-between h-11 rounded-[var(--radius-sm)] px-3 text-[13px] font-semibold border text-left transition ${active ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)] border-[var(--border)] bg-[var(--surface-2)] hover:bg-[var(--surface-hover)]'}`}
                    style={active ? { background: 'var(--accent-soft)', borderColor: 'var(--accent-border)' } : undefined}>
                    <span className="truncate">{f.name}</span>{active && <Check size={15} className="text-[var(--accent)] shrink-0" />}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {tab === 'style' && (
          <section className="card p-4">
            <h3 className="text-[15px] font-semibold mb-3">Стиль игры</h3>
            <div className="space-y-2">
              {STYLES.map((s) => {
                const active = s.value === style; const Icon = s.Icon;
                return (
                  <button key={s.value} onClick={() => setStyle(s.value)}
                    className={`w-full flex items-center gap-3 text-left rounded-[var(--radius-sm)] px-3 py-2.5 border transition ${active ? '' : 'border-[var(--border)] bg-[var(--surface-2)] hover:bg-[var(--surface-hover)]'}`}
                    style={active ? { background: 'var(--accent-soft)', borderColor: 'var(--accent-border)' } : undefined}>
                    <span className={`w-9 h-9 rounded-lg grid place-items-center shrink-0 ${active ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'}`} style={{ background: active ? 'rgba(25,230,140,0.12)' : 'var(--surface-hover)' }}><Icon size={18} /></span>
                    <span className="min-w-0"><span className="block text-sm font-semibold">{s.label}</span><span className="block text-xs text-[var(--text-muted)] truncate">{s.desc}</span></span>
                    {active && <Check size={16} className="text-[var(--accent)] ml-auto shrink-0" />}
                  </button>
                );
              })}
            </div>
          </section>
        )}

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

        {error && <div className="text-sm text-[var(--red)] px-1">{error}</div>}
        <button onClick={onSave} disabled={pending || !gkOk} className="btn btn-primary w-full">
          {pending ? 'Сохраняю…' : saved ? <><Check size={16} /> Сохранено</> : 'Сохранить тактику'}
        </button>
      </div>
    </div>
  );
}

function Slider({ label, hint, value, onChange }: { label: string; hint: [string, string]; value: number; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="flex justify-between items-baseline mb-2">
        <span className="text-[13px] font-medium text-[var(--text-primary)]">{label}</span>
        <span className="text-[13px] font-semibold text-[var(--accent)] tabular">{value}</span>
      </div>
      <input type="range" min={0} max={100} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <div className="flex justify-between text-[11px] text-[var(--text-muted)] mt-1.5"><span>{hint[0]}</span><span>{hint[1]}</span></div>
    </div>
  );
}
