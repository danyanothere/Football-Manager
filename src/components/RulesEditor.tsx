'use client';

import { useState } from 'react';
import { addRule } from '@/app/dashboard/rules/actions';

type P = { id: string; name: string; position: string; is_starter: boolean };

const CONDITIONS = [
  { value: 'injury', label: 'Травма игрока', needsMinute: false, hint: 'выйдет замена вместо травмированного' },
  { value: 'red_card', label: 'Красная карточка', needsMinute: false, hint: 'перестроение после удаления' },
  { value: 'losing_after', label: 'Проигрываю после минуты', needsMinute: true, hint: 'усилить атаку, если горим' },
  { value: 'winning_after', label: 'Выигрываю после минуты', needsMinute: true, hint: 'усушить игру в обороне' },
  { value: 'minute', label: 'Просто на минуте', needsMinute: true, hint: 'плановая замена' },
  { value: 'fitness_below', label: 'Устал (fitness < 55)', needsMinute: true, hint: 'заменить уставшего после минуты' },
];

const POS = [
  { value: 'GK', label: 'Вратарь' },
  { value: 'DEF', label: 'Защитник' },
  { value: 'MID', label: 'Полузащитник' },
  { value: 'FWD', label: 'Нападающий' },
];

export default function RulesEditor({ players }: { players: P[] }) {
  const starters = players.filter((p) => p.is_starter);
  const bench = players.filter((p) => !p.is_starter);

  const [condition, setCondition] = useState('injury');
  const [outMode, setOutMode] = useState('auto');
  const [inMode, setInMode] = useState('position');

  const cond = CONDITIONS.find((c) => c.value === condition)!;
  const autoAllowed = condition === 'injury';

  const sel = 'w-full rounded-[var(--radius-sm)] bg-[var(--bg)] border border-[var(--border)] px-3 h-10 text-sm outline-none focus:border-[var(--accent)]';

  return (
    <form action={addRule} className="rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
      {/* ЕСЛИ */}
      <Step label="ЕСЛИ" color="var(--amber)">
        <select name="condition" value={condition} onChange={(e) => { setCondition(e.target.value); if (e.target.value !== 'injury' && outMode === 'auto') setOutMode('position'); }} className={sel}>
          {CONDITIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
        {cond.needsMinute && (
          <div className="mt-2 flex items-center gap-2">
            <span className="text-xs text-[var(--text-muted)] whitespace-nowrap">начиная с минуты</span>
            <input name="minute" type="number" min={1} max={120} defaultValue={60} className={`${sel} w-24`} />
          </div>
        )}
        <p className="text-[11px] text-[var(--text-muted)] mt-2">{cond.hint}</p>
      </Step>

      {/* ТО убрать */}
      <Step label="ТО УБРАТЬ" color="var(--red)">
        <select name="out_mode" value={outMode} onChange={(e) => setOutMode(e.target.value)} className={sel}>
          {autoAllowed && <option value="auto">Автоматически (травмированного)</option>}
          <option value="position">Любого этой позиции</option>
          <option value="player">Конкретного игрока</option>
        </select>
        {outMode === 'position' && (
          <select name="out_position" className={`${sel} mt-2`}>
            {POS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        )}
        {outMode === 'player' && (
          <select name="out_player_id" className={`${sel} mt-2`}>
            {starters.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.position})</option>)}
          </select>
        )}
      </Step>

      {/* И ВЫПУСТИТЬ */}
      <Step label="И ВЫПУСТИТЬ" color="var(--accent)">
        <select name="in_mode" value={inMode} onChange={(e) => setInMode(e.target.value)} className={sel}>
          <option value="position">Запасного той же позиции (авто)</option>
          <option value="player">Конкретного запасного</option>
        </select>
        {inMode === 'player' && (
          <select name="in_player_id" className={`${sel} mt-2`}>
            {bench.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.position})</option>)}
          </select>
        )}
      </Step>

      {/* ПРИОРИТЕТ */}
      <Step label="ПРИОРИТЕТ" color="var(--blue)" last>
        <div className="flex items-center gap-2">
          <input name="priority" type="number" min={0} max={99} defaultValue={0} className={`${sel} w-24`} />
          <span className="text-xs text-[var(--text-muted)]">меньше = раньше проверяется</span>
        </div>
      </Step>

      <div className="p-4 border-t border-[var(--border)]">
        <button className="btn btn-primary w-full">Добавить правило</button>
      </div>
    </form>
  );
}

function Step({ label, color, children, last }: { label: string; color: string; children: React.ReactNode; last?: boolean }) {
  return (
    <div className={`p-4 ${last ? '' : 'border-b border-[var(--border)]'}`}>
      <div className="flex items-center gap-2 mb-2">
        <span className="w-1 h-3.5 rounded-full" style={{ background: color }} />
        <span className="text-[11px] font-bold tracking-wider" style={{ color }}>{label}</span>
      </div>
      {children}
    </div>
  );
}
