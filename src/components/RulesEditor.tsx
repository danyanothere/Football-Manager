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

  const sel = 'w-full rounded-lg bg-[#0d160f] border border-white/10 px-3 py-2 text-sm outline-none focus:border-emerald-500';
  const lbl = 'block text-xs text-[#8fb59d] mb-1';

  return (
    <form action={addRule} className="bg-[#12211a] border border-white/10 rounded-xl p-5 space-y-4">
      <h3 className="font-semibold">Новое правило</h3>

      {/* Условие */}
      <div>
        <label className={lbl}>ЕСЛИ (условие)</label>
        <select name="condition" value={condition} onChange={(e) => { setCondition(e.target.value); if (e.target.value !== 'injury' && outMode === 'auto') setOutMode('position'); }} className={sel}>
          {CONDITIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
        <p className="text-[11px] text-[#8fb59d] mt-1">{cond.hint}</p>
      </div>

      {/* Минута */}
      {cond.needsMinute && (
        <div>
          <label className={lbl}>Минута (с какой действует)</label>
          <input name="minute" type="number" min={1} max={120} defaultValue={60} className={sel} />
        </div>
      )}

      {/* Кого убрать */}
      <div>
        <label className={lbl}>ТО убрать с поля</label>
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
      </div>

      {/* Кого выпустить */}
      <div>
        <label className={lbl}>И выпустить</label>
        <select name="in_mode" value={inMode} onChange={(e) => setInMode(e.target.value)} className={sel}>
          <option value="position">Запасного той же позиции (авто)</option>
          <option value="player">Конкретного запасного</option>
        </select>
        {inMode === 'player' && (
          <select name="in_player_id" className={`${sel} mt-2`}>
            {bench.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.position})</option>)}
          </select>
        )}
      </div>

      {/* Приоритет */}
      <div>
        <label className={lbl}>Приоритет (меньше = раньше проверяется)</label>
        <input name="priority" type="number" min={0} max={99} defaultValue={0} className={sel} />
      </div>

      <button className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#07120b] font-semibold py-2.5 text-sm transition">
        Добавить правило
      </button>
    </form>
  );
}
