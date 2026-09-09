'use client';

// 2D-рендерер матча: анимация поверх authoritative-состояния.
// Он НЕ решает исход — только визуализирует владение/пас/удар/движение и
// раскрывает события синхронно (гол — только когда мяч визуально дошёл до ворот).
// Домейн (движок/сессия) не трогает.
import { useEffect, useRef, useState, useMemo } from 'react';
import Pitch from './Pitch';
import { buildTimeline, revealedAt, nextPendingGoal, actionId, type EngineEvent } from '@/lib/game/visualActions';

export type FP = { id: string; name: string; pos: string; stamina?: number };
export type FieldEvent = EngineEvent;
export type RevealState = { minute: number; hs: number; as: number; revealed: FieldEvent[] };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const surname = (n: string) => n.trim().split(/\s+/).slice(-1)[0] || n;
const initials = (n: string) => { const p = n.trim().split(/\s+/); return ((p[0]?.[0] ?? '') + (p[1]?.[0] ?? '')).toUpperCase() || (p[0]?.[0] ?? '?').toUpperCase(); };

// Зоны детальных позиций (для home, атакующего ВПРАВО): x — глубина, y — фланг.
const ZONE: Record<string, { x: number; y: number }> = {
  GK: { x: 0.05, y: 0.5 },
  LB: { x: 0.24, y: 0.86 }, RB: { x: 0.24, y: 0.14 }, CB: { x: 0.19, y: 0.5 }, LWB: { x: 0.3, y: 0.9 }, RWB: { x: 0.3, y: 0.1 },
  CDM: { x: 0.36, y: 0.5 }, CM: { x: 0.45, y: 0.5 }, CAM: { x: 0.56, y: 0.5 }, LM: { x: 0.45, y: 0.85 }, RM: { x: 0.45, y: 0.15 },
  LW: { x: 0.68, y: 0.85 }, RW: { x: 0.68, y: 0.15 }, CF: { x: 0.66, y: 0.5 }, ST: { x: 0.72, y: 0.5 },
};
const groupOf = (pos: string) => pos === 'GK' ? 'GK' : ['LB', 'CB', 'RB', 'LWB', 'RWB'].includes(pos) ? 'DEF' : ['LW', 'RW', 'CF', 'ST'].includes(pos) ? 'FWD' : 'MID';

type RP = { id: string; name: string; label: string; pos: string; group: string; bx: number; by: number; x: number; y: number; tx: number; ty: number };
type Ball = { x: number; y: number; tx: number; ty: number; mode: 'carry' | 'pass' | 'shot' };
type Sim = { home: RP[]; away: RP[]; ball: Ball; poss: 'home' | 'away'; carrier: number; actionAt: number };

function anchors(players: FP[]): RP[] {
  // Раскладываем игроков по зонам; одинаковые позиции разводим по флангу.
  const byGroup: Record<string, FP[]> = { GK: [], DEF: [], MID: [], FWD: [] };
  for (const p of players) byGroup[groupOf(p.pos)].push(p);
  const out: RP[] = [];
  for (const p of players) {
    const z = ZONE[p.pos] ?? { x: 0.45, y: 0.5 };
    const peers = byGroup[groupOf(p.pos)];
    const idx = peers.indexOf(p); const n = peers.length;
    // если несколько одинаковых — слегка разносим по y
    const spread = n > 1 && ZONE[p.pos] ? (idx - (n - 1) / 2) * 0.14 : 0;
    const by = clamp(z.y + (ZONE[p.pos] ? 0 : (idx - (n - 1) / 2) * 0.18) + spread * 0.3, 0.08, 0.92);
    out.push({ id: p.id, name: surname(p.name), label: p.pos === 'GK' ? 'GK' : initials(p.name), pos: p.pos, group: groupOf(p.pos), bx: z.x, by, x: z.x, y: by, tx: z.x, ty: by });
  }
  return out;
}

export default function MatchField({
  home, away, homeClubId, homeColor, homeTextColor, awayColor, awayTextColor,
  events, targetMinute, secondHalf, seed, paused = false, speed = 1, onReveal, onSelect,
}: {
  home: FP[]; away: FP[]; homeClubId: string; homeColor: string; homeTextColor: string; awayColor: string; awayTextColor: string;
  events: FieldEvent[]; targetMinute: number; secondHalf: boolean; seed: number;
  paused?: boolean; speed?: number;
  onReveal?: (r: RevealState) => void;
  onSelect?: (id: string) => void;
}) {
  const [view, setView] = useState<View>({ players: [], ball: undefined });
  const sim = useRef<Sim | null>(null);
  const raf = useRef(0);
  const advanceRef = useRef<(dt: number, now: number) => void>(() => {});
  const viewPropsRef = useRef<ViewProps>({ home, away, homeColor, homeTextColor, awayColor, awayTextColor, onSelect });
  const playMin = useRef(0);              // визуальная минута воспроизведения
  const revealedGoals = useRef<Set<string>>(new Set()); // id завершённых голевых действий
  const shotAnim = useRef<{ id: string; until: number; scoringHome: boolean } | null>(null);
  const lastReveal = useRef('');
  const rng = useRef(mulberry32(seed));

  // Визуальный таймлайн + карта id→исходное событие (для onReveal в engine-форме).
  const timeline = useMemo(() => buildTimeline(events, homeClubId), [events, homeClubId]);
  const evById = useMemo(() => {
    const m = new Map<string, FieldEvent>();
    events.forEach((e, i) => m.set(actionId(e, i), e));
    return m;
  }, [events]);

  const homeRight = !secondHalf; // 1-й тайм home атакует вправо, 2-й — влево

  // Пересобираем составы при смене live-lineup (замены меняют маркеры)
  const homeIds = home.map((p) => p.id).join(',');
  const awayIds = away.map((p) => p.id).join(',');
  useEffect(() => {
    const prev = sim.current;
    const h = anchors(home), a = anchors(away);
    if (prev) { // сохраняем текущие координаты для оставшихся игроков (плавность)
      const keep = (arr: RP[], old: RP[]) => arr.forEach((p) => { const o = old.find((q) => q.id === p.id); if (o) { p.x = o.x; p.y = o.y; } });
      keep(h, prev.home); keep(a, prev.away);
    }
    placeAnchors(h, 'home', homeRight); placeAnchors(a, 'away', homeRight);
    sim.current = { home: h, away: a, ball: prev?.ball ?? { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, mode: 'carry' }, poss: prev?.poss ?? 'home', carrier: prev?.carrier ?? 0, actionAt: 0 };
    // ре-рендер произойдёт на ближайшем кадре RAF; форсировать setState не нужно.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeIds, awayIds, secondHalf]);

  function advance(dt: number, now: number) {
    if (paused || !sim.current) return;
    const s = sim.current!;
    // Клок: догоняем authoritative. Если далеко позади — resync (быстрая перемотка).
    const behind = targetMinute - playMin.current;
    const gpm = 0.5 * speed + (behind > 6 ? behind * 0.6 : 0); // игровых минут в секунду
    playMin.current = Math.min(targetMinute, playMin.current + gpm * dt);
    const pm = playMin.current;

    // Голы: раскрываем ТОЛЬКО после короткой анимации удара к воротам
    if (!shotAnim.current) {
      const goal = nextPendingGoal(timeline, pm, revealedGoals.current);
      if (goal) {
        const scoringHome = goal.side === 'home';
        s.poss = scoringHome ? 'home' : 'away';
        const atkRight = scoringHome ? homeRight : !homeRight;
        s.ball = { x: atkRight ? 0.82 : 0.18, y: 0.5, tx: atkRight ? 0.99 : 0.01, ty: 0.5, mode: 'shot' };
        shotAnim.current = { id: goal.id, until: now + 700 / speed, scoringHome };
      }
    } else if (now >= shotAnim.current.until) {
      revealedGoals.current.add(shotAnim.current.id);
      const s2 = sim.current!; s2.poss = shotAnim.current.scoringHome ? 'away' : 'home';
      s2.ball = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, mode: 'carry' };
      shotAnim.current = null;
    }

    stepMovement(dt);
    reportReveal(pm);
  }

  function reportReveal(pm: number) {
    const { hs, as, revealed } = revealedAt(timeline, Math.floor(pm), revealedGoals.current);
    const key = `${Math.floor(pm)}|${hs}|${as}|${revealed.length}`;
    if (key !== lastReveal.current) {
      lastReveal.current = key;
      const origs = revealed.map((a) => evById.get(a.id)).filter((e): e is FieldEvent => !!e);
      onReveal?.({ minute: Math.floor(pm), hs, as, revealed: origs });
    }
  }

  function stepMovement(dt: number) {
    const s = sim.current!; const ball = s.ball;
    const teams: [RP[], 'home' | 'away', boolean][] = [[s.home, 'home', homeRight], [s.away, 'away', !homeRight]];

    // Фазовое действие с мячом (пас/дриблинг/потеря) — только в открытой игре
    if (ball.mode !== 'shot') {
      s.actionAt -= dt * speed;
      if (s.actionAt <= 0) {
        s.actionAt = 0.5 + rng.current() * 0.8;
        const team = s.poss === 'home' ? s.home : s.away;
        const atkRight = s.poss === 'home' ? homeRight : !homeRight; const dir = atkRight ? 1 : -1;
        const carrier = team[s.carrier] ?? team[0];
        const r = rng.current();
        if (r < 0.14) { s.poss = s.poss === 'home' ? 'away' : 'home'; ball.mode = 'carry'; }        // потеря
        else if (r < 0.62) {                                                                        // пас вперёд ближайшему
          const cand = team.map((p, i) => ({ p, i })).filter(({ p, i }) => i !== s.carrier && p.group !== 'GK' && dir * (p.x - carrier.x) > -0.06);
          cand.sort((a, b) => Math.hypot(a.p.x - carrier.x, a.p.y - carrier.y) - Math.hypot(b.p.x - carrier.x, b.p.y - carrier.y));
          const pick = cand[Math.floor(rng.current() * Math.min(3, cand.length))] ?? cand[0];
          if (pick) { ball.tx = pick.p.x; ball.ty = pick.p.y; ball.mode = 'pass'; s.carrier = pick.i; }
        } else { ball.tx = clamp(carrier.x + dir * 0.12, 0.04, 0.96); ball.ty = clamp(carrier.y + (rng.current() - 0.5) * 0.12, 0.06, 0.94); ball.mode = 'carry'; }
      }
    }

    // Движение мяча
    const bs = ball.mode === 'shot' ? 0.28 : ball.mode === 'pass' ? 0.18 : 0.22;
    ball.x += (ball.tx - ball.x) * bs; ball.y += (ball.ty - ball.y) * bs;
    if (ball.mode === 'pass' && Math.hypot(ball.tx - ball.x, ball.ty - ball.y) < 0.02) ball.mode = 'carry';

    // Цели игроков: якорь зоны → сдвиг к мячу + владение; вратарь у своих ворот
    for (const [team, side, atkRight] of teams) {
      const hasPoss = s.poss === side; const dir = atkRight ? 1 : -1;
      team.forEach((p) => {
        if (p.group === 'GK') { p.tx = atkRight ? 0.045 : 0.955; p.ty = clamp(0.5 + (ball.y - 0.5) * 0.5, 0.36, 0.64); return; }
        const shift = hasPoss ? 0.06 * dir : -0.04 * dir;
        const pull = p.group === 'FWD' ? 0.16 : p.group === 'MID' ? 0.12 : 0.05;
        p.tx = clamp(p.bx + shift + (ball.x - 0.5) * pull, 0.05, 0.95);
        p.ty = clamp(p.by * 0.64 + ball.y * 0.36, 0.05, 0.95);
      });
      // Носитель держит мяч у ног; иначе ближайший прессингует
      if (hasPoss) { const c = team[s.carrier]; if (c && c.group !== 'GK' && ball.mode !== 'pass') { c.tx = ball.x - dir * 0.02; c.ty = ball.y; } }
      else { let ni = -1, nd = 9; team.forEach((p, i) => { if (p.group === 'GK') return; const d = Math.hypot(p.x - ball.x, p.y - ball.y); if (d < nd) { nd = d; ni = i; } }); if (ni >= 0) { team[ni].tx = ball.x - dir * 0.03; team[ni].ty = ball.y; } }
    }

    // Интерполяция
    const k = Math.min(1, dt * 3.2 * speed + 0.06);
    for (const [team] of teams) for (const p of team) { p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; }

    // Разведение (анти-наложение) в px-пространстве
    const all = [...s.home, ...s.away];
    const PX = (x: number) => 40 + x * 970, PY = (y: number) => 40 + y * 600;
    for (let iter = 0; iter < 2; iter++) for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) {
      const A = all[a], B = all[b]; const ddx = PX(A.x) - PX(B.x), ddy = PY(A.y) - PY(B.y);
      const dist = Math.hypot(ddx, ddy) || 0.01; const MIN = 50;
      if (dist < MIN) { const push = (MIN - dist) / 2, ux = ddx / dist, uy = ddy / dist; A.x = clamp(A.x + ux * push / 970, 0.03, 0.97); A.y = clamp(A.y + uy * push / 600, 0.03, 0.97); B.x = clamp(B.x - ux * push / 970, 0.03, 0.97); B.y = clamp(B.y - uy * push / 600, 0.03, 0.97); }
    }
  }

  // Свежие ссылки на advance и пропсы держим в ref (обновляются в эффекте, не в
  // render), чтобы RAF-цикл запускался один раз и не читал устаревшие значения.
  useEffect(() => {
    advanceRef.current = advance;
    viewPropsRef.current = { home, away, homeColor, homeTextColor, awayColor, awayTextColor, onSelect };
  });

  // Единственный RAF-цикл. Физика — по dt; коммит вида в state троттлится (~33fps).
  // sim/refs читаются ВНУТРИ callback (не в render) — это допустимо.
  useEffect(() => {
    let last = performance.now(); let lastCommit = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      advanceRef.current(dt, now);
      if (now - lastCommit >= 30 && sim.current) { lastCommit = now; setView(buildView(sim.current, viewPropsRef.current)); }
      raf.current = requestAnimationFrame(loop);
    };
    raf.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf.current);
  }, []);

  return <Pitch players={view.players} ball={view.ball} />;
}

type ViewProps = { home: FP[]; away: FP[]; homeColor: string; homeTextColor: string; awayColor: string; awayTextColor: string; onSelect?: (id: string) => void };
type Token = { id: string; x: number; y: number; label: string; name: string; color: string; textColor: string; gk: boolean; glow: boolean; warn: boolean; onClick?: (id: string) => void };
type View = { players: Token[]; ball?: { x: number; y: number; mode: string } };

function buildView(s: Sim, vp: ViewProps): View {
  const carrierId = (s.poss === 'home' ? s.home : s.away)[s.carrier]?.id;
  const staMap = new Map([...vp.home, ...vp.away].map((p) => [p.id, p.stamina ?? 100]));
  const mk = (team: RP[], color: string, text: string): Token[] => team.map((p) => ({ id: p.id, x: p.x, y: p.y, label: p.label, name: p.name, color, textColor: text, gk: p.group === 'GK', glow: p.id === carrierId, warn: (staMap.get(p.id) ?? 100) < 30, onClick: vp.onSelect }));
  return { players: [...mk(s.home, vp.homeColor, vp.homeTextColor), ...mk(s.away, vp.awayColor, vp.awayTextColor)], ball: { x: s.ball.x, y: s.ball.y, mode: s.ball.mode === 'carry' ? 'carry' : 'travel' } };
}

function placeAnchors(team: RP[], side: 'home' | 'away', homeRight: boolean) {
  const mirror = side === 'home' ? !homeRight : homeRight; // away зеркалит
  for (const p of team) { const ax = mirror ? 1 - p.bx : p.bx; p.bx = ax; if (p.x === p.tx) { p.x = ax; p.tx = ax; } }
}

function mulberry32(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
