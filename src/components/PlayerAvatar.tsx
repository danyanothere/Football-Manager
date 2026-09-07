// Аватар игрока: фото по avatar_url, иначе — детерминированный фолбэк
// (инициалы + цвет из id). Работает и на сервере (без хуков).
type P = { id: string; first_name?: string; last_name?: string; name?: string; avatar_url?: string | null };

const SIZES = { sm: 28, md: 40, lg: 88 } as const;

function hue(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 360;
  return h;
}

function initials(p: P): string {
  const f = p.first_name?.[0] ?? '';
  const l = p.last_name?.[0] ?? '';
  const both = (f + l).toUpperCase();
  if (both) return both;
  const n = (p.name ?? '').trim().split(/\s+/);
  return ((n[0]?.[0] ?? '') + (n[1]?.[0] ?? '')).toUpperCase() || (n[0]?.[0] ?? '?').toUpperCase();
}

export default function PlayerAvatar({ player, size = 'md' }: { player: P; size?: keyof typeof SIZES }) {
  const px = SIZES[size];
  if (player.avatar_url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={player.avatar_url} alt="" width={px} height={px}
      className="rounded-full object-cover shrink-0" style={{ width: px, height: px }} />;
  }
  const h = hue(player.id);
  const fontSize = Math.round(px * 0.38);
  return (
    <span aria-hidden className="rounded-full shrink-0 grid place-items-center font-semibold select-none"
      style={{
        width: px, height: px, fontSize,
        color: `hsl(${h} 70% 88%)`,
        background: `linear-gradient(150deg, hsl(${h} 45% 30%), hsl(${(h + 40) % 360} 45% 20%))`,
        border: '1px solid rgba(255,255,255,0.08)',
      }}>
      {initials(player)}
    </span>
  );
}
