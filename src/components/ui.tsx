// Переиспользуемые презентационные UI-компоненты ClubSync.
import type { ReactNode } from 'react';
import type { PositionType } from '@/lib/game/types';

/* ---------- Деньги ---------- */
export function formatMoney(n: number): string {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return '€' + (v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1) + 'M';
  if (v >= 1_000) return '€' + Math.round(v / 1_000) + 'K';
  return '€' + v;
}
export function MoneyValue({ value, className = '' }: { value: number; className?: string }) {
  return <span className={`tabular ${className}`}>{formatMoney(value)}</span>;
}

/* ---------- Заголовок страницы ---------- */
export function PageHeader({
  title, subtitle, right,
}: { title: string; subtitle?: ReactNode; right?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 mb-7">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="text-[var(--text-secondary)] mt-1.5 text-sm">{subtitle}</p>}
      </div>
      {right && <div className="flex items-center gap-3">{right}</div>}
    </header>
  );
}

/* ---------- Строка статистики (без тяжёлых карточек) ---------- */
export function StatStrip({ items }: { items: { value: ReactNode; label: string; accent?: boolean }[] }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[var(--border)] rounded-[var(--radius-md)] overflow-hidden mb-7">
      {items.map((it, i) => (
        <div key={i} className="bg-[var(--surface)] px-5 py-4">
          <div className={`stat-num text-[26px] leading-none ${it.accent ? 'text-[var(--accent)]' : 'text-[var(--text-primary)]'}`}>{it.value}</div>
          <div className="eyebrow mt-2">{it.label}</div>
        </div>
      ))}
    </div>
  );
}

/* ---------- Заголовок секции ---------- */
export function SectionHeader({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between mb-3">
      <h3>{title}</h3>
      {right}
    </div>
  );
}

/* ---------- Бейдж позиции (семантические цвета) ---------- */
const POS_META: Record<PositionType, { label: string; color: string }> = {
  GK: { label: 'GK', color: 'var(--pos-gk)' },
  DEF: { label: 'DEF', color: 'var(--pos-def)' },
  MID: { label: 'MID', color: 'var(--pos-mid)' },
  FWD: { label: 'FWD', color: 'var(--pos-fwd)' },
};
export function PositionBadge({ position }: { position: PositionType }) {
  const m = POS_META[position];
  return (
    <span className="inline-flex items-center justify-center min-w-[42px] h-[22px] px-2 rounded-md text-[11px] font-bold tabular"
      style={{ color: m.color, background: `color-mix(in srgb, ${m.color} 14%, transparent)` }}>
      {m.label}
    </span>
  );
}

/* ---------- Рейтинг (OVR) с цветовой градацией ---------- */
export function Rating({ value, size = 'md' }: { value: number; size?: 'sm' | 'md' | 'lg' }) {
  const color = value >= 84 ? 'var(--accent)' : value >= 76 ? 'var(--blue)' : value >= 68 ? 'var(--text-primary)' : value >= 60 ? 'var(--amber)' : 'var(--text-muted)';
  const sz = size === 'lg' ? 'text-[22px] w-11 h-11' : size === 'sm' ? 'text-[13px] w-8 h-8' : 'text-[16px] w-9 h-9';
  return (
    <span className={`inline-flex items-center justify-center rounded-lg stat-num ${sz}`}
      style={{ color, background: `color-mix(in srgb, ${color} 12%, transparent)` }}>
      {value}
    </span>
  );
}

/* ---------- Аватар игрока (инициалы) ---------- */
export function Avatar({ name, position, size = 34 }: { name: string; position?: PositionType; size?: number }) {
  const initials = name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const color = position ? POS_META[position].color : 'var(--text-secondary)';
  return (
    <span className="inline-flex items-center justify-center rounded-full font-semibold shrink-0"
      style={{ width: size, height: size, fontSize: size * 0.36, color, background: `color-mix(in srgb, ${color} 16%, var(--surface-2))`, border: `1px solid color-mix(in srgb, ${color} 30%, transparent)` }}>
      {initials}
    </span>
  );
}

/* ---------- Эмблема клуба (щит) ---------- */
export function ClubBadge({
  short, primary, secondary, size = 40,
}: { short: string; primary: string; secondary: string; size?: number }) {
  return (
    <span className="relative inline-grid place-items-center shrink-0 overflow-hidden"
      style={{
        width: size, height: size,
        borderRadius: size * 0.28,
        background: `linear-gradient(150deg, ${primary}, color-mix(in srgb, ${primary} 72%, #000))`,
        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${secondary} 45%, transparent), 0 2px 6px rgba(0,0,0,.35)`,
      }}>
      {/* лёгкая диагональная полоса — «геральдика» */}
      <span className="absolute inset-0 opacity-25"
        style={{ background: `linear-gradient(120deg, transparent 46%, ${secondary} 46%, ${secondary} 56%, transparent 56%)` }} />
      <span className="relative font-extrabold tabular" style={{ color: secondary, fontSize: size * 0.34, letterSpacing: '-0.02em' }}>{short}</span>
    </span>
  );
}

/* ---------- Идентичность игрока (аватар + имя + подпись) ---------- */
export function PlayerIdentity({ name, sub, position }: { name: string; sub?: string; position?: PositionType }) {
  return (
    <div className="flex items-center gap-3 min-w-0">
      <Avatar name={name} position={position} />
      <div className="min-w-0">
        <div className="font-medium text-[var(--text-primary)] truncate leading-tight">{name}</div>
        {sub && <div className="text-xs text-[var(--text-muted)] truncate">{sub}</div>}
      </div>
    </div>
  );
}
