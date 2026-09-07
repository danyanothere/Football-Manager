// Переиспользуемые презентационные UI-компоненты ClubSync.
import type { ReactNode } from 'react';
import type { PositionType } from '@/lib/game/types';
import { positionGroup } from '@/lib/game/positions';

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
// Принимает как широкую группу (GK/DEF/MID/FWD), так и детальную позицию
// (CB/LB/CDM/…): текст = позиция как есть, цвет = по группе.
export function PositionBadge({ position }: { position: string }) {
  const color = POS_META[positionGroup(position)].color;
  return (
    <span className="inline-flex items-center justify-center min-w-[42px] h-[22px] px-2 rounded-md text-[11px] font-bold tabular"
      style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}>
      {position}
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

/* ---------- Эмблема клуба (генерируемая: форма + стиль + инициалы) ---------- */
export type BadgeShape = 'shield' | 'rounded' | 'circle' | 'crest' | 'hex' | 'minimal';
export type BadgeStyle = 'split' | 'diagonal' | 'band' | 'solid';

const SHAPE_PATH: Record<Exclude<BadgeShape, 'circle'>, string> = {
  shield: 'M50 4 L94 18 L94 52 C94 78 74 92 50 96 C26 92 6 78 6 52 L6 18 Z',
  rounded: 'M50 4 L90 15 Q94 16 94 30 L94 50 C94 78 74 94 50 96 C26 94 6 78 6 50 L6 30 Q6 16 10 15 Z',
  crest: 'M10 8 L90 8 L90 50 C90 76 72 90 50 96 C28 90 10 76 10 50 Z',
  hex: 'M50 4 L90 27 L90 73 L50 96 L10 73 L10 27 Z',
  minimal: 'M24 8 L76 8 Q92 8 92 24 L92 76 Q92 92 76 92 L24 92 Q8 92 8 76 L8 24 Q8 8 24 8 Z',
};

function luminance(hex: string): number {
  const h = hex.replace('#', ''); if (h.length < 6) return 0.5;
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
function hashId(...s: string[]): string {
  let h = 0; const str = s.join('|');
  for (let i = 0; i < str.length; i++) { h = (h * 31 + str.charCodeAt(i)) | 0; }
  return 'cb' + Math.abs(h).toString(36);
}

export function ClubBadge({
  short, primary, secondary, size = 40, shape = 'shield', style = 'split',
}: { short: string; primary: string; secondary: string; size?: number; shape?: BadgeShape; style?: BadgeStyle }) {
  const id = hashId(shape, style, primary, secondary, short);
  const ink = luminance(primary) > 0.6 ? '#0b1712' : '#ffffff';
  const isCircle = shape === 'circle';

  const layout = (() => {
    if (style === 'diagonal') return <polygon points="100,0 100,100 0,100" fill={secondary} opacity="0.9" />;
    if (style === 'band') return <rect x="0" y="38" width="100" height="24" fill={secondary} opacity="0.9" />;
    if (style === 'split') return <rect x="50" y="0" width="50" height="100" fill={secondary} opacity="0.9" />;
    return null; // solid
  })();

  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className="shrink-0 block" style={{ filter: 'drop-shadow(0 2px 4px rgba(0,0,0,.4))' }}>
      <defs>
        <clipPath id={id}>
          {isCircle ? <circle cx="50" cy="52" r="46" /> : <path d={SHAPE_PATH[shape]} />}
        </clipPath>
      </defs>
      <g clipPath={`url(#${id})`}>
        <rect x="0" y="0" width="100" height="100" fill={primary} />
        {layout}
      </g>
      {isCircle
        ? <circle cx="50" cy="52" r="46" fill="none" stroke={ink} strokeOpacity="0.35" strokeWidth="2" />
        : <path d={SHAPE_PATH[shape]} fill="none" stroke={ink} strokeOpacity="0.3" strokeWidth="2" />}
      <text x="50" y={isCircle ? 63 : 60} textAnchor="middle" fontFamily="var(--font-body), sans-serif"
        fontSize="34" fontWeight="800" fill={ink} style={{ letterSpacing: '-0.03em' }}>{short}</text>
    </svg>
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
