'use client';

// Презентационный компонент поля сверху со всей разметкой.
// Принимает игроков с координатами x,y в долях (0..1) для домашней команды,
// атакующей ВПРАВО. Можно отзеркалить (mirror) для смены сторон/гостей.
// Если передан onMove — игроков можно перетаскивать по полю.
import { useRef } from 'react';

type PitchPlayer = {
  id: string;
  x: number; // 0..1 вдоль поля (0 = свои ворота)
  y: number; // 0..1 поперёк
  label: string; // номер или инициалы
  name?: string;
  color: string;
  textColor: string;
  glow?: boolean;   // активный игрок (у мяча) — акцентная подсветка
  gk?: boolean;     // индикатор вратаря
  warn?: boolean;   // не на своей позиции — предупреждающее кольцо
  danger?: boolean; // грубая ошибка (напр. не вратарь на GK)
  ovr?: number;     // рейтинг (бейдж на маркере)
  badge?: 'yellow' | 'red'; // карточка, показанная в матче
  onClick?: (id: string) => void;
};

const W = 1050;
const H = 680;
const MX = 40; // поля отступа = толщина рамки
const MY = 40;

// Перевод доли поля в пиксели viewBox (с учётом рамки)
function px(x: number) { return MX + x * (W - 2 * MX); }
function py(y: number) { return MY + y * (H - 2 * MY); }

export default function Pitch({
  players,
  mirror = false,
  ball,
  animate = false,
  onMove,
}: {
  players: PitchPlayer[];
  mirror?: boolean;
  ball?: { x: number; y: number; mode?: string }; // позиция мяча в долях поля 0..1 (+ режим для вращения)
  animate?: boolean; // плавные переходы (для повтора матча)
  onMove?: (id: string, x: number, y: number) => void; // перетаскивание
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragId = useRef<string | null>(null);
  const moved = useRef(false);

  // Перевод координат указателя в доли поля
  function toFraction(clientX: number, clientY: number) {
    const svg = svgRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    let fx = (pt.x - MX) / (W - 2 * MX);
    let fy = (pt.y - MY) / (H - 2 * MY);
    fx = Math.max(0.02, Math.min(0.98, fx));
    fy = Math.max(0.03, Math.min(0.97, fy));
    if (mirror) fx = 1 - fx;
    return { x: fx, y: fy };
  }

  function onPointerDown(e: React.PointerEvent, id: string) {
    if (!onMove) return;
    e.preventDefault();
    dragId.current = id;
    moved.current = false;
    (e.target as Element).setPointerCapture?.(e.pointerId);
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!onMove || !dragId.current) return;
    moved.current = true;
    const f = toFraction(e.clientX, e.clientY);
    if (f) onMove(dragId.current, f.x, f.y);
  }
  function onPointerUp() { dragId.current = null; }

  return (
    <svg ref={svgRef} viewBox="0 0 1050 680" xmlns="http://www.w3.org/2000/svg"
      className="w-full h-auto rounded-xl shadow-2xl"
      style={{ touchAction: onMove ? 'none' : undefined }}
      onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerLeave={onPointerUp}
      role="img" aria-label="Тактическая доска — поле сверху">
      <defs>
        <pattern id="pitchStripes" width="150" height="680" patternUnits="userSpaceOnUse">
          <rect width="150" height="680" fill="#195b38" />
          <rect x="75" width="75" height="680" fill="#164f32" />
        </pattern>
        <radialGradient id="pitchVign" cx="50%" cy="42%" r="75%">
          <stop offset="55%" stopColor="#000" stopOpacity="0" />
          <stop offset="100%" stopColor="#000" stopOpacity="0.34" />
        </radialGradient>
        <linearGradient id="pitchSheen" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.05" />
          <stop offset="0.25" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>

      <rect x="0" y="0" width="1050" height="680" fill="url(#pitchStripes)" />
      <rect x="0" y="0" width="1050" height="680" fill="url(#pitchSheen)" />
      <rect x="0" y="0" width="1050" height="680" fill="url(#pitchVign)" />

      <g fill="none" stroke="rgba(255,255,255,0.62)" strokeWidth="2.5">
        <rect x="40" y="40" width="970" height="600" />
        <line x1="525" y1="40" x2="525" y2="640" />
        <circle cx="525" cy="340" r="82" />
        <circle cx="525" cy="340" r="4" fill="rgba(255,255,255,0.92)" stroke="none" />
        {/* Левая штрафная/вратарская */}
        <rect x="40" y="180" width="150" height="320" />
        <rect x="40" y="255" width="55" height="170" />
        <circle cx="150" cy="340" r="4" fill="rgba(255,255,255,0.92)" stroke="none" />
        <path d="M 190 268 A 82 82 0 0 1 190 412" />
        {/* Правая штрафная/вратарская */}
        <rect x="860" y="180" width="150" height="320" />
        <rect x="955" y="255" width="55" height="170" />
        <circle cx="900" cy="340" r="4" fill="rgba(255,255,255,0.92)" stroke="none" />
        <path d="M 860 268 A 82 82 0 0 0 860 412" />
        {/* Угловые дуги */}
        <path d="M 40 50 A 10 10 0 0 1 50 40" />
        <path d="M 1000 40 A 10 10 0 0 1 1010 50" />
        <path d="M 1010 630 A 10 10 0 0 1 1000 640" />
        <path d="M 50 640 A 10 10 0 0 1 40 630" />
        {/* Ворота */}
        <rect x="22" y="300" width="18" height="80" />
        <rect x="1010" y="300" width="18" height="80" />
      </g>

      {/* Игроки */}
      <g fontFamily="var(--font-body), system-ui, sans-serif" fontWeight="700" fontSize="16" textAnchor="middle">
        {players.map((p) => {
          const fx = mirror ? 1 - p.x : p.x;
          const cx = px(fx);
          const cy = py(p.y);
          const interactive = onMove || p.onClick;
          return (
            <g key={p.id}
              className={interactive ? 'pitch-token' : undefined}
              style={{ cursor: onMove ? 'grab' : p.onClick ? 'pointer' : 'default', transition: animate ? 'transform 0.6s ease' : undefined }}
              onClick={p.onClick ? () => { if (!moved.current) p.onClick!(p.id); } : undefined}
              onPointerDown={onMove ? (e) => onPointerDown(e, p.id) : undefined}>
              {/* тень */}
              <ellipse cx={cx} cy={cy + 25} rx="18" ry="4.5" fill="#000" opacity="0.28"
                style={{ transition: animate ? 'cx 0.6s ease, cy 0.6s ease' : undefined }} />
              {/* акцентная подсветка активного игрока */}
              {p.glow && <circle cx={cx} cy={cy} r="28" fill="none" stroke="#29e68c" strokeWidth="2.5" opacity="0.85" />}
              {/* предупреждение «не на своей позиции» / грубая ошибка */}
              {(p.warn || p.danger) && !p.glow && (
                <circle cx={cx} cy={cy} r="28" fill="none" stroke={p.danger ? '#ff6374' : '#f2b84b'} strokeWidth="2.5"
                  strokeDasharray="4 4" opacity="0.9" />
              )}
              {/* тёмный токен с цветным ободком */}
              <circle cx={cx} cy={cy} r={p.glow ? 25 : 24} fill="#0b1712" stroke={p.gk ? '#f2b84b' : p.color} strokeWidth={p.gk ? 3.5 : 3}
                style={{ transition: animate ? 'cx 0.6s ease, cy 0.6s ease' : undefined }} />
              <text x={cx} y={cy + 6.5} fill="#f2f6f3" fontSize="18" style={{ transition: animate ? 'x 0.6s ease, y 0.6s ease' : undefined }}>{p.label}</text>
              {p.name && (
                <text x={cx} y={cy + 44} fill="#f2f6f3" fontSize="14" fontWeight="600"
                  style={{ paintOrder: 'stroke', stroke: '#04140c', strokeWidth: 4, transition: animate ? 'x 0.6s ease, y 0.6s ease' : undefined }}>
                  {p.name}
                </text>
              )}
              {/* Карточка над игроком (жёлтая/красная) */}
              {p.badge && (
                <rect x={cx - 26} y={cy - 34} width={11} height={15} rx={2}
                  fill={p.badge === 'red' ? '#ff4d5e' : '#f5c542'} stroke="#04140c" strokeWidth={1.5} />
              )}
              {/* Бейдж рейтинга (OVR) в углу маркера */}
              {p.ovr != null && (
                <g style={{ transition: animate ? 'transform 0.6s ease' : undefined }}>
                  <circle cx={cx + 18} cy={cy - 16} r="10.5" fill="#0b1712" stroke={p.color} strokeWidth="1.5" />
                  <text x={cx + 18} y={cy - 12} fill="#f2f6f3" fontSize="11.5" fontWeight="800">{p.ovr}</text>
                </g>
              )}
            </g>
          );
        })}
      </g>

      {/* Мяч — стилизованный футбольный мяч (панели + тень + лёгкое вращение) */}
      {ball && <Football cx={px(ball.x)} cy={py(ball.y)} animate={animate} mode={ball.mode} />}
    </svg>
  );
}

// Пятиугольник (тёмная центральная панель) + расходящиеся швы + намёки на
// соседние панели у кромки. Радиус мяча R (крупнее для читаемости).
const R = 12;
const PENTA = Array.from({ length: 5 }, (_, i) => {
  const a = (-90 + i * 72) * (Math.PI / 180);
  return { x: Math.cos(a) * 3.7, y: Math.sin(a) * 3.7, a };
});

function Football({ cx, cy, animate, mode }: { cx: number; cy: number; animate?: boolean; mode?: string }) {
  const pentaPath = 'M ' + PENTA.map((p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' L ') + ' Z';
  const dur = mode === 'travel' ? 0.7 : 2.6; // быстрее вращение в полёте (пас/удар)
  return (
    <g transform={`translate(${cx} ${cy})`}
      style={{ transition: animate ? 'transform 0.5s linear' : undefined }}>
      {/* тень */}
      <ellipse cx={0} cy={R + 3} rx={R * 0.85} ry={2.6} fill="#000" opacity="0.32" />
      {/* корпус */}
      <circle r={R} fill="#f6f8f5" stroke="#0a1a11" strokeWidth="1.4" />
      {/* вращающиеся панели */}
      <g>
        <animateTransform attributeName="transform" type="rotate" from="0" to="360" dur={`${dur}s`} repeatCount="indefinite" />
        <path d={pentaPath} fill="#12241a" />
        {PENTA.map((p, i) => (
          <line key={i} x1={p.x * 1.02} y1={p.y * 1.02} x2={Math.cos(p.a) * R} y2={Math.sin(p.a) * R}
            stroke="#12241a" strokeWidth="1.15" strokeLinecap="round" />
        ))}
        {PENTA.map((p, i) => {
          const mid = (-90 + (i + 0.5) * 72) * (Math.PI / 180);
          return <circle key={`e${i}`} cx={Math.cos(mid) * (R - 1.6)} cy={Math.sin(mid) * (R - 1.6)} r={1.5} fill="#12241a" opacity="0.9" />;
        })}
      </g>
      {/* мягкий блик */}
      <circle cx={-R * 0.3} cy={-R * 0.35} r={R * 0.32} fill="#fff" opacity="0.5" />
    </g>
  );
}
