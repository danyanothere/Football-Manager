'use client';

import { useState } from 'react';
import { useFormStatus } from 'react-dom';
import { Check } from 'lucide-react';
import { ClubBadge, type BadgeShape, type BadgeStyle } from './ui';
import { createClub } from '@/app/dashboard/actions';

const PRIMARY = ['#e8eef2', '#d7263d', '#1e5bd6', '#38bdf8', '#059669', '#0b0b0b', '#7c3aed', '#f97316', '#eab308', '#14b8a6'];
const SECONDARY = ['#0b0b0b', '#ffffff', '#d7263d', '#f2c14e', '#1e5bd6', '#059669', '#38bdf8', '#7c3aed', '#f97316', '#94a3b8'];
const SHAPES: { v: BadgeShape; label: string }[] = [
  { v: 'shield', label: 'Щит' }, { v: 'rounded', label: 'Округлый' }, { v: 'circle', label: 'Круг' },
  { v: 'crest', label: 'Герб' }, { v: 'hex', label: 'Гекс' }, { v: 'minimal', label: 'Минимал' },
];
const STYLES: { v: BadgeStyle; label: string }[] = [
  { v: 'split', label: 'Вертикаль' }, { v: 'diagonal', label: 'Диагональ' }, { v: 'band', label: 'Полоса' }, { v: 'solid', label: 'Сплошной' },
];

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button disabled={pending} className="btn btn-primary w-full">
      {pending ? 'Создаём клуб…' : <>Создать клуб →</>}
    </button>
  );
}

export default function ClubIdentityBuilder() {
  const [name, setName] = useState('');
  const [short, setShort] = useState('');
  const [primary, setPrimary] = useState(PRIMARY[0]);
  const [secondary, setSecondary] = useState(SECONDARY[0]);
  const [shape, setShape] = useState<BadgeShape>('shield');
  const [style, setStyle] = useState<BadgeStyle>('split');

  const inp = 'w-full rounded-[var(--radius-sm)] bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2.5 text-sm outline-none focus:border-[var(--accent)]';
  const lbl = 'block text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5';
  const displayShort = (short || name.slice(0, 3)).toUpperCase() || 'FC';

  const Swatch = ({ c, on, sel }: { c: string; on: () => void; sel: boolean }) => (
    <button type="button" onClick={on} title={c}
      className={`w-8 h-8 rounded-lg border-2 grid place-items-center transition ${sel ? 'border-[var(--accent)] scale-105' : 'border-transparent hover:border-white/20'}`}
      style={{ background: c }}>
      {sel && <Check size={14} style={{ color: luminance(c) > 0.6 ? '#111' : '#fff' }} />}
    </button>
  );

  return (
    <form action={createClub} className="grid md:grid-cols-[1fr_300px] gap-8">
      <input type="hidden" name="primary_color" value={primary} />
      <input type="hidden" name="secondary_color" value={secondary} />
      <input type="hidden" name="badge_shape" value={shape} />
      <input type="hidden" name="badge_style" value={style} />

      {/* Контролы */}
      <div className="space-y-5">
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <div>
            <label className={lbl}>Название клуба</label>
            <input name="name" required value={name} onChange={(e) => setName(e.target.value)} className={inp} placeholder="Энергетик" />
          </div>
          <div>
            <label className={lbl}>Код</label>
            <input name="short_name" required maxLength={4} value={short} onChange={(e) => setShort(e.target.value.toUpperCase())} className={`${inp} w-24 text-center uppercase`} placeholder="FCE" />
          </div>
        </div>

        <div>
          <label className={lbl}>Основной цвет</label>
          <div className="flex flex-wrap gap-2">{PRIMARY.map((c) => <Swatch key={c} c={c} sel={primary === c} on={() => setPrimary(c)} />)}</div>
        </div>
        <div>
          <label className={lbl}>Дополнительный цвет</label>
          <div className="flex flex-wrap gap-2">{SECONDARY.map((c) => <Swatch key={c} c={c} sel={secondary === c} on={() => setSecondary(c)} />)}</div>
        </div>

        <div>
          <label className={lbl}>Форма эмблемы</label>
          <div className="grid grid-cols-6 gap-2">
            {SHAPES.map((s) => (
              <button key={s.v} type="button" onClick={() => setShape(s.v)}
                className={`flex flex-col items-center gap-1 py-2 rounded-[var(--radius-sm)] border transition ${shape === s.v ? 'border-[var(--accent-border)]' : 'border-[var(--border)] hover:bg-[var(--surface-hover)]'}`}
                style={shape === s.v ? { background: 'var(--accent-soft)' } : undefined}>
                <ClubBadge short={displayShort} primary={primary} secondary={secondary} shape={s.v} style={style} size={30} />
                <span className="text-[10px] text-[var(--text-muted)]">{s.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className={lbl}>Стиль эмблемы</label>
          <div className="grid grid-cols-4 gap-2">
            {STYLES.map((s) => (
              <button key={s.v} type="button" onClick={() => setStyle(s.v)}
                className={`flex flex-col items-center gap-1 py-2 rounded-[var(--radius-sm)] border transition ${style === s.v ? 'border-[var(--accent-border)]' : 'border-[var(--border)] hover:bg-[var(--surface-hover)]'}`}
                style={style === s.v ? { background: 'var(--accent-soft)' } : undefined}>
                <ClubBadge short={displayShort} primary={primary} secondary={secondary} shape={shape} style={s.v} size={30} />
                <span className="text-[10px] text-[var(--text-muted)]">{s.label}</span>
              </button>
            ))}
          </div>
        </div>

        <Submit />
      </div>

      {/* Живое превью */}
      <aside className="rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-2)] p-6 flex flex-col items-center text-center h-fit md:sticky md:top-6">
        <div className="eyebrow mb-4">Превью клуба</div>
        <ClubBadge short={displayShort} primary={primary} secondary={secondary} shape={shape} style={style} size={128} />
        <div className="font-display text-xl font-semibold mt-4">{name || 'Название клуба'}</div>
        <div className="text-sm text-[var(--text-muted)]">{displayShort}</div>
        <div className="w-full mt-5 pt-4 border-t border-[var(--border)] flex items-center justify-center gap-4">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"><span className="w-4 h-4 rounded" style={{ background: primary }} /> Основной</div>
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"><span className="w-4 h-4 rounded" style={{ background: secondary }} /> Доп.</div>
        </div>
      </aside>
    </form>
  );
}

function luminance(hex: string): number {
  const h = hex.replace('#', ''); if (h.length < 6) return 0.5;
  return (0.299 * parseInt(h.slice(0, 2), 16) + 0.587 * parseInt(h.slice(2, 4), 16) + 0.114 * parseInt(h.slice(4, 6), 16)) / 255;
}
