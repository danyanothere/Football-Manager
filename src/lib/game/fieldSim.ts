// Визуальная симуляция движения на 2D-поле (только картинка, на исход матча
// не влияет). Чистые функции без React — их можно тестировать без браузера.

export type FP = { id: string; name: string; pos: string; stamina?: number };
export type Side = 'home' | 'away';
export type RP = { id: string; name: string; label: string; pos: string; group: string; bx: number; by: number; x: number; y: number; tx: number; ty: number };
export type Ball = { x: number; y: number; tx: number; ty: number; mode: 'carry' | 'pass' | 'shot' };
// afterShot — чем закончится текущий удар, если это не гол: сейв вратаря или мимо.
export type Sim = { home: RP[]; away: RP[]; ball: Ball; poss: Side; carrierId: string | null; drib: { x: number; y: number } | null; actionAt: number; afterShot: 'save' | 'miss' | null };
export type Ctx = { speed: number; homeRight: boolean; rng: () => number };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const surname = (n: string) => n.trim().split(/\s+/).slice(-1)[0] || n;
const initials = (n: string) => { const p = n.trim().split(/\s+/); return ((p[0]?.[0] ?? '') + (p[1]?.[0] ?? '')).toUpperCase() || (p[0]?.[0] ?? '?').toUpperCase(); };

// Зоны позиций для команды, атакующей ВПРАВО: x — глубина (0 — свои ворота),
// y — фланг (0 — верх поля = ЛЕВЫЙ фланг по ходу атаки). Покрыты все коды
// слотов схем (LCB, RCM, LST…) и групповые коды на случай отсутствия слота.
export const ZONE: Record<string, { x: number; y: number }> = {
  GK: { x: 0.05, y: 0.5 },
  LB: { x: 0.24, y: 0.14 }, LCB: { x: 0.2, y: 0.36 }, CB: { x: 0.19, y: 0.5 }, RCB: { x: 0.2, y: 0.64 }, RB: { x: 0.24, y: 0.86 },
  LWB: { x: 0.32, y: 0.1 }, RWB: { x: 0.32, y: 0.9 },
  CDM: { x: 0.34, y: 0.5 }, LCM: { x: 0.44, y: 0.36 }, CM: { x: 0.44, y: 0.5 }, RCM: { x: 0.44, y: 0.64 }, CAM: { x: 0.56, y: 0.5 },
  LM: { x: 0.46, y: 0.14 }, RM: { x: 0.46, y: 0.86 },
  LW: { x: 0.66, y: 0.15 }, RW: { x: 0.66, y: 0.85 },
  LST: { x: 0.7, y: 0.4 }, ST: { x: 0.72, y: 0.5 }, RST: { x: 0.7, y: 0.6 }, CF: { x: 0.64, y: 0.5 },
  DEF: { x: 0.22, y: 0.5 }, MID: { x: 0.45, y: 0.5 }, FWD: { x: 0.68, y: 0.5 },
};
const DEFS = ['LB', 'LCB', 'CB', 'RCB', 'RB', 'LWB', 'RWB', 'DEF'];
const FWDS = ['LW', 'RW', 'LST', 'ST', 'RST', 'CF', 'FWD'];
export const groupOf = (pos: string) => pos === 'GK' ? 'GK' : DEFS.includes(pos) ? 'DEF' : FWDS.includes(pos) ? 'FWD' : 'MID';

// Скорости в долях поля в секунду (при скорости матча 1x).
export const RUN = 0.2;
const PASS = 0.95;
const SHOT = 1.8;
export const PX = 970, PY = 600;   // размер поля в px (для расстояний)
const MIN_GAP = 48;                // минимальная дистанция между игроками, px

export const atkRightOf = (side: Side, homeRight: boolean) => (side === 'home' ? homeRight : !homeRight);

// Якоря команды с учётом направления атаки (атака влево = поворот на 180°).
export function anchors(players: FP[], atkRight: boolean): RP[] {
  const count: Record<string, number> = {}, seen: Record<string, number> = {};
  for (const p of players) count[p.pos] = (count[p.pos] ?? 0) + 1;
  return players.map((p) => {
    const z = ZONE[p.pos] ?? ZONE.MID;
    const n = count[p.pos], i = (seen[p.pos] = (seen[p.pos] ?? 0) + 1) - 1;
    const y0 = clamp(z.y + (n > 1 ? (i - (n - 1) / 2) * 0.16 : 0), 0.08, 0.92); // одинаковые коды разводим
    const bx = atkRight ? z.x : 1 - z.x, by = atkRight ? y0 : 1 - y0;
    return { id: p.id, name: surname(p.name), label: p.pos === 'GK' ? 'GK' : initials(p.name), pos: p.pos, group: groupOf(p.pos), bx, by, x: bx, y: by, tx: bx, ty: by };
  });
}

// Ближайший к точке полевой игрок (вратарь мяч в открытой игре не водит).
export function nearest(team: RP[], x: number, y: number): RP | undefined {
  let best: RP | undefined, bd = Infinity;
  for (const p of team) {
    if (p.group === 'GK') continue;
    const d = Math.hypot((p.x - x) * PX, (p.y - y) * PY);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

// Собрать симуляцию; при замене/смене сторон сохраняет координаты оставшихся игроков.
export function buildSim(home: FP[], away: FP[], homeRight: boolean, prev: Sim | null): Sim {
  const h = anchors(home, homeRight), a = anchors(away, !homeRight);
  if (prev) {
    const keep = (arr: RP[], old: RP[]) => arr.forEach((p) => { const o = old.find((q) => q.id === p.id); if (o) { p.x = o.x; p.y = o.y; } });
    keep(h, prev.home); keep(a, prev.away);
  }
  const s: Sim = {
    home: h, away: a,
    ball: prev?.ball ?? { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, mode: 'carry' },
    poss: prev?.poss ?? 'home', carrierId: prev?.carrierId ?? null, drib: null, actionAt: 0.8, afterShot: null,
  };
  const team = s[s.poss];
  if (!team.some((p) => p.id === s.carrierId && p.group !== 'GK')) s.carrierId = nearest(team, s.ball.x, s.ball.y)?.id ?? null;
  return s;
}

// Розыгрыш с центра: мяч в центре у ближайшего к нему игрока команды side.
export function kickoff(s: Sim, side: Side) {
  s.poss = side; s.drib = null; s.actionAt = 1.2; s.afterShot = null;
  s.ball = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, mode: 'carry' };
  s.carrierId = nearest(s[side], 0.5, 0.5)?.id ?? null;
}

// Удар по воротам (перед раскрытием гола): бьёт самый продвинутый игрок атакующей стороны.
// outcome: 'goal' — в сетку; 'save' — в створ, мяч у вратаря; 'miss' — мимо ворот.
export function startShot(s: Sim, scoring: Side, c: Ctx, outcome: 'goal' | 'save' | 'miss' = 'goal', shooterId?: string | null) {
  const dir = atkRightOf(scoring, c.homeRight) ? 1 : -1;
  const shooter = s[scoring].find((p) => p.id === shooterId && p.group !== 'GK')
    ?? s[scoring].filter((p) => p.group !== 'GK').sort((a, b) => dir * (b.x - a.x))[0];
  s.poss = scoring; s.drib = null; s.carrierId = shooter?.id ?? null;
  s.afterShot = outcome === 'goal' ? null : outcome;
  const sx = shooter ? shooter.x : 0.5 + dir * 0.3, sy = shooter ? shooter.y : 0.5;
  const line = dir > 0 ? 0.995 : 0.005, gkLine = dir > 0 ? 0.955 : 0.045;
  const ty = outcome === 'miss'
    ? (c.rng() < 0.5 ? 0.3 + c.rng() * 0.08 : 0.62 + c.rng() * 0.08)   // мимо штанги
    : 0.46 + c.rng() * 0.08;                                            // в створ
  s.ball = { x: sx, y: sy, tx: outcome === 'save' ? gkLine : line, ty, mode: 'shot' };
}

// Реакция на событие движка (не гол). Возвращает true, если событие показано на поле.
export function applyEvent(s: Sim, type: string, side: Side | null, playerId: string | null, c: Ctx): boolean {
  if (!side) return false;
  const other: Side = side === 'home' ? 'away' : 'home';
  const dir = atkRightOf(side, c.homeRight) ? 1 : -1;
  switch (type) {
    case 'SAVE': startShot(s, side, c, 'save', playerId); return true;
    case 'SHOT': startShot(s, side, c, 'miss', playerId); return true;
    case 'CORNER': {
      // Мяч у углового флажка атакующей стороны; подаёт ближайший атакующий.
      const fx = dir > 0 ? 0.985 : 0.015, fy = c.rng() < 0.5 ? 0.03 : 0.97;
      s.poss = side; s.drib = null; s.afterShot = null; s.actionAt = 1.4;
      s.ball = { x: fx, y: fy, tx: fx, ty: fy, mode: 'carry' };
      s.carrierId = nearest(s[side], fx, fy)?.id ?? null;
      return true;
    }
    case 'OFFSIDE': case 'FOUL': {
      // Мяч переходит сопернику: штрафной с места нарушения.
      s.poss = other; s.drib = null; s.afterShot = null; s.actionAt = 1.1;
      if (s.ball.mode !== 'carry') { s.ball.mode = 'carry'; s.ball.tx = s.ball.x; s.ball.ty = s.ball.y; }
      s.carrierId = nearest(s[other], s.ball.x, s.ball.y)?.id ?? null;
      return true;
    }
    default: return false;
  }
}

// Один шаг движения на dt секунд. Скорости заданы в секунду — результат не зависит от FPS.
export function stepMovement(s: Sim, dt: number, c: Ctx) {
  const ball = s.ball; const r = c.rng; const speed = c.speed;
  const other: Side = s.poss === 'home' ? 'away' : 'home';
  let carrier = s[s.poss].find((p) => p.id === s.carrierId);
  if (!carrier || carrier.group === 'GK') { carrier = nearest(s[s.poss], ball.x, ball.y); s.carrierId = carrier?.id ?? null; }
  const dirPoss = atkRightOf(s.poss, c.homeRight) ? 1 : -1;

  // 1. Решение владельца (пас / ведение / потеря) — только когда мяч у ног.
  if (ball.mode === 'carry' && carrier) {
    s.actionAt -= dt * speed;
    if (s.actionAt <= 0) {
      s.actionAt = 0.6 + r() * 0.9;
      const roll = r();
      if (roll < 0.15) {
        // Потеря: мяч переходит ближайшему сопернику (а не случайному игроку).
        const taker = nearest(s[other], ball.x, ball.y);
        s.poss = other; s.carrierId = taker?.id ?? null; s.drib = null;
      } else if (roll < 0.65) {
        // Пас одному из трёх ближайших партнёров, не назад за спину.
        const from = carrier;
        const mates = s[s.poss].filter((p) => p.id !== from.id && p.group !== 'GK' && dirPoss * (p.x - from.x) > -0.08)
          .sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y));
        const mate = mates[Math.floor(r() * Math.min(3, mates.length))];
        if (mate) {
          ball.tx = clamp(mate.x + dirPoss * 0.03, 0.03, 0.97); ball.ty = mate.y; // пас на ход
          ball.mode = 'pass'; s.carrierId = mate.id; s.drib = null;
        }
      } else {
        // Ведение вперёд с небольшим смещением по флангу.
        s.drib = { x: clamp(carrier.x + dirPoss * (0.07 + r() * 0.06), 0.05, 0.95), y: clamp(carrier.y + (r() - 0.5) * 0.12, 0.08, 0.92) };
      }
    }
  }

  // 2. Цели игроков: якорь позиции + сдвиг за мячом; команда с мячом выше.
  for (const side of ['home', 'away'] as const) {
    const dir = atkRightOf(side, c.homeRight) ? 1 : -1; const hasPoss = s.poss === side;
    for (const p of s[side]) {
      if (p.group === 'GK') { p.tx = dir > 0 ? 0.045 : 0.955; p.ty = clamp(0.5 + (ball.y - 0.5) * 0.4, 0.38, 0.62); continue; }
      const shift = hasPoss ? 0.07 * dir : -0.05 * dir;
      const pull = p.group === 'FWD' ? 0.14 : p.group === 'MID' ? 0.12 : 0.07;
      p.tx = clamp(p.bx + shift + (ball.x - 0.5) * pull, 0.05, 0.95);
      p.ty = clamp(p.by + (ball.y - p.by) * 0.22, 0.06, 0.94);
    }
  }
  const holder = s[s.poss].find((p) => p.id === s.carrierId);
  if (holder) {
    if (ball.mode === 'pass') { holder.tx = ball.tx; holder.ty = ball.ty; }        // получатель идёт навстречу
    else if (ball.mode === 'carry') { holder.tx = s.drib?.x ?? holder.x; holder.ty = s.drib?.y ?? holder.y; }
  }
  // Один прессингующий: держит дистанцию со стороны своих ворот (не налезает на владельца).
  const defSide: Side = s.poss === 'home' ? 'away' : 'home';
  const defDir = atkRightOf(defSide, c.homeRight) ? 1 : -1;
  const presser = ball.mode !== 'shot' ? nearest(s[defSide], ball.x, ball.y) : undefined;
  if (presser) { presser.tx = clamp(ball.x - defDir * 0.055, 0.04, 0.96); presser.ty = clamp(ball.y + 0.02, 0.05, 0.95); }

  // Остальные уступают дорогу и ТЕКУЩЕМУ положению мяча/владельца, а не только его цели —
  // иначе ведущий мяч игрок «въезжает» в стоящих на пути.
  if (holder && ball.mode !== 'shot') {
    for (const p of [...s.home, ...s.away]) {
      if (p === holder) continue;
      for (const [ox, oy] of [[holder.x, holder.y], [ball.x, ball.y]]) {
        const dx = (p.tx - ox) * PX, dy = (p.ty - oy) * PY; const d = Math.hypot(dx, dy) || 0.01;
        if (d < 60) { p.tx = clamp(p.tx + dx / d * (60 - d) / PX, 0.03, 0.97); p.ty = clamp(p.ty + dy / d * (60 - d) / PY, 0.04, 0.96); }
      }
    }
  }

  // 3. Разведение ЦЕЛЕЙ (не позиций — иначе дрожание). Владелец мяча закреплён.
  const all = [...s.home, ...s.away];
  for (let it = 0; it < 3; it++) for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) {
    const A = all[a], B = all[b];
    const dx = (A.tx - B.tx) * PX, dy = (A.ty - B.ty) * PY; const d = Math.hypot(dx, dy) || 0.01;
    if (d >= MIN_GAP) continue;
    const push = MIN_GAP - d, ux = dx / d, uy = dy / d;
    const wa = A === holder ? 0 : B === holder ? 1 : 0.5, wb = 1 - wa;
    A.tx = clamp(A.tx + ux * push * wa / PX, 0.03, 0.97); A.ty = clamp(A.ty + uy * push * wa / PY, 0.04, 0.96);
    B.tx = clamp(B.tx - ux * push * wb / PX, 0.03, 0.97); B.ty = clamp(B.ty - uy * push * wb / PY, 0.04, 0.96);
  }
  // 4. Движение к целям: плавно и не быстрее RUN.
  const ease = 1 - Math.exp(-4 * dt * speed);
  for (const p of all) {
    const dx = p.tx - p.x, dy = p.ty - p.y; const d = Math.hypot(dx, dy);
    if (d < 1e-5) continue;
    // Ускорение только у прессингующего и у получателя паса; ведение — обычным бегом.
    const boost = p === presser || (p === holder && ball.mode === 'pass') ? 1.35 : 1;
    const max = RUN * speed * dt * boost;
    const step = Math.min(d * ease + max * 0.15, max, d);
    p.x += (dx / d) * step; p.y += (dy / d) * step;
  }

  // 5. Мяч: в полёте летит с постоянной скоростью, иначе — у ног владельца.
  if (ball.mode === 'pass' || ball.mode === 'shot') {
    const v = (ball.mode === 'shot' ? SHOT : PASS) * speed * dt;
    const dx = ball.tx - ball.x, dy = ball.ty - ball.y; const d = Math.hypot(dx, dy);
    if (d <= v) {
      ball.x = ball.tx; ball.y = ball.ty;
      if (ball.mode === 'pass') ball.mode = 'carry';
      else if (s.afterShot) {
        // Сейв — мяч у вратаря, мимо — удар от ворот; разыгрывает обороняющаяся сторона.
        const def: Side = s.poss === 'home' ? 'away' : 'home';
        const own = atkRightOf(def, c.homeRight) ? 0.1 : 0.9;
        s.poss = def; s.drib = null; s.afterShot = null; s.actionAt = 1.0;
        s.ball = { x: own, y: 0.5, tx: own, ty: 0.5, mode: 'carry' };
        s.carrierId = nearest(s[def], own, 0.5)?.id ?? null;
      }
    }
    else { ball.x += (dx / d) * v; ball.y += (dy / d) * v; }
  } else if (holder) {
    ball.x = holder.x + dirPossNow(s, c) * 0.014; ball.y = holder.y + 0.018; ball.tx = ball.x; ball.ty = ball.y;
  }
}

const dirPossNow = (s: Sim, c: Ctx) => (atkRightOf(s.poss, c.homeRight) ? 1 : -1);
