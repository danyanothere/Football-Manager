'use client';

import { useState } from 'react';

// Пресеты клубных форм: [основной, дополнительный]
const KITS: { name: string; primary: string; secondary: string }[] = [
  { name: 'Классика', primary: '#f5f5f5', secondary: '#d7263d' },
  { name: 'Рубин', primary: '#d7263d', secondary: '#0b0b0b' },
  { name: 'Лазурь', primary: '#2563eb', secondary: '#f5f5f5' },
  { name: 'Ночь', primary: '#0b0b0b', secondary: '#f2c14e' },
  { name: 'Небо', primary: '#38bdf8', secondary: '#0b1e3a' },
  { name: 'Изумруд', primary: '#059669', secondary: '#f5f5f5' },
  { name: 'Пурпур', primary: '#7c3aed', secondary: '#f5f5f5' },
  { name: 'Бордо', primary: '#7f1d1d', secondary: '#38bdf8' },
  { name: 'Пламя', primary: '#f97316', secondary: '#0b0b0b' },
  { name: 'Бирюза', primary: '#14b8a6', secondary: '#0b0b0b' },
  { name: 'Сталь', primary: '#64748b', secondary: '#f5f5f5' },
  { name: 'Золото', primary: '#eab308', secondary: '#0b0b0b' },
];

export default function ColorKitPicker() {
  const [idx, setIdx] = useState(0);
  const kit = KITS[idx];

  return (
    <div>
      <label className="block text-xs uppercase tracking-wider text-[var(--muted)] mb-2">Форма клуба</label>
      <input type="hidden" name="primary_color" value={kit.primary} />
      <input type="hidden" name="secondary_color" value={kit.secondary} />

      <div className="grid grid-cols-6 gap-2">
        {KITS.map((k, i) => (
          <button key={k.name} type="button" onClick={() => setIdx(i)} title={k.name}
            className={`aspect-square rounded-xl grid place-items-center border-2 transition ${
              i === idx ? 'border-[var(--accent)] scale-105' : 'border-transparent hover:border-white/20'
            }`}
            style={{ background: k.primary }}>
            <span className="w-3.5 h-3.5 rounded-full" style={{ background: k.secondary }} />
          </button>
        ))}
      </div>

      {/* Превью формы */}
      <div className="mt-3 flex items-center gap-3">
        <div className="w-12 h-12 rounded-xl grid place-items-center font-bold text-lg font-display shadow-lg"
          style={{ background: kit.primary, color: kit.secondary }}>
          FC
        </div>
        <span className="text-sm text-[var(--muted)]">Выбрано: <b className="text-[var(--text)]">{kit.name}</b></span>
      </div>
    </div>
  );
}
