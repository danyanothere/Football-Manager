'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Play, Pause, ChevronRight, Goal, Square, HeartPulse, ArrowLeftRight, Flag, CornerUpRight, ShieldAlert, Target, Clock, type LucideIcon } from 'lucide-react';
import Pitch from './Pitch';
import { ClubBadge } from './ui';
import { MATCH_WIN_REWARD, MATCH_DRAW_REWARD, MATCH_LOSS_REWARD } from '@/lib/game/economy';
import { formatMoney } from './ui';

type SnapPlayer = { name: string; x: number; y: number; position: string };
type Team = { name: string; short: string; color: string; textColor: string; formation: string | null; ovr: number | null; players: SnapPlayer[] };
type REvent = { id: string; minute: number; type: string; clubId: string | null; text: string };
type Phase = 'PRE' | 'FIRST' | 'HALF' | 'SECOND' | 'FULL';
type SubP = { id: string; name: string; pos: string; fitness: number };
const fitColor = (f: number) => f >= 75 ? 'var(--accent)' : f >= 55 ? 'var(--text-secondary)' : f >= 40 ? '#f2b84b' : 'var(--red)';

type RP = { name: string; label: string; pos: string; bx: number; by: number; x: number; y: number; tx: number; ty: number };
type Sim = {
  home: RP[]; away: RP[];
  ball: { x: number; y: number; tx: number; ty: number; mode: 'carry' | 'travel' };
  poss: 'home' | 'away'; carrier: number; actionAt: number;
};

// Длительность ВСЕГО матча в реальном времени (делится на два тайма).
const DURATION_OPTS = [
  { label: 'Быстро', hint: '~1 мин', half: 30 },
  { label: 'Обычно', hint: '~2 мин', half: 60 },
  { label: 'Подробно', hint: '~4 мин', half: 120 },
];
const initials = (name: string) => { const p = name.trim().split(/\s+/); return ((p[0]?.[0] ?? '') + (p[1]?.[0] ?? '')).toUpperCase() || (p[0]?.[0] ?? '?').toUpperCase(); };
const surname = (name: string) => name.trim().split(/\s+/).slice(-1)[0] ?? '';
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// Иконка + цвет события ленты (иконки из lucide, без эмодзи)
const EVENT_META: Record<string, { Icon: LucideIcon; color: string; fill?: boolean }> = {
  goal: { Icon: Goal, color: 'var(--accent)' },
  yellow_card: { Icon: Square, color: '#f2b84b', fill: true },
  red_card: { Icon: Square, color: 'var(--red)', fill: true },
  injury: { Icon: HeartPulse, color: 'var(--red)' },
  substitution: { Icon: ArrowLeftRight, color: 'var(--text-secondary)' },
  offside: { Icon: Flag, color: 'var(--text-secondary)' },
  foul: { Icon: ShieldAlert, color: 'var(--text-muted)' },
  corner: { Icon: CornerUpRight, color: 'var(--text-secondary)' },
  stoppage: { Icon: Clock, color: 'var(--text-muted)' },
};

// Живая статистика из УЖЕ открытых событий (без спойлера будущего)
function liveStats(revealed: REvent[], homeClubId: string) {
  const z = () => ({ shots: 0, onTarget: 0, corners: 0, fouls: 0, offsides: 0 });
  const h = z(), a = z();
  for (const e of revealed) {
    const side = e.clubId === homeClubId ? h : e.clubId ? a : null;
    if (!side) continue;
    if (e.type === 'goal') { side.shots++; side.onTarget++; }
    else if (e.type === 'save') { side.shots++; side.onTarget++; }
    else if (e.type === 'shot') side.shots++;
    else if (e.type === 'corner') side.corners++;
    else if (e.type === 'foul') side.fouls++;
    else if (e.type === 'offside') side.offsides++;
  }
  return { h, a };
}

export default function MatchViewer({
  fixtureId, homeClubId, myClubId, home, away, stats, warnings, reportHref,
  instantAction, finishAction, sub, subAction,
}: {
  fixtureId: string; homeClubId: string; myClubId: string | null;
  home: Team; away: Team;
  stats?: { home: Record<string, number>; away: Record<string, number> } | null;
  warnings?: string[];
  reportHref?: string;
  instantAction?: (fd: FormData) => void | Promise<void>; // «Сразу к результату» / «Показать итог»
  finishAction?: (fd: FormData) => void | Promise<void>;  // «К отчёту» на FULL_TIME
  sub?: { subsUsed: number; max: number; starters: SubP[]; bench: SubP[] }; // данные для замен
  subAction?: (fd: FormData) => Promise<{ ok: boolean; error?: string; subsUsed?: number }>;
}) {
  const [phase, setPhase] = useState<Phase>('PRE');
  const [halfDur, setHalfDur] = useState(60); // сек на тайм (≈2 мин на матч)
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [minute, setMinute] = useState(0);
  const [revealed, setRevealed] = useState<REvent[]>([]);
  const [shownGoals, setShownGoals] = useState<Set<string>>(new Set());
  const scheduledGoals = useRef<Set<string>>(new Set());
  const [, setFrame] = useState(0);
  // Компенсированное время (stoppage): +N к 45'/90'
  const [stoppageMin, setStoppageMin] = useState(0);
  const [stoppageNotes, setStoppageNotes] = useState<{ minute: number; text: string }[]>([]);
  const stoppageTarget = useRef(0);
  const stoppageElapsed = useRef(0);
  const revealedRef = useRef<REvent[]>([]);
  revealedRef.current = revealed;
  // Ручные замены
  const [subOpen, setSubOpen] = useState(false);
  const [subField, setSubField] = useState<SubP[]>(sub?.starters ?? []);
  const [subBench, setSubBench] = useState<SubP[]>(sub?.bench ?? []);
  const [subsUsed, setSubsUsed] = useState(sub?.subsUsed ?? 0);
  const [selOut, setSelOut] = useState<string | null>(null);
  const [selIn, setSelIn] = useState<string | null>(null);
  const [subErr, setSubErr] = useState<string | null>(null);
  const [subPending, setSubPending] = useState(false);

  const sim = useRef<Sim | null>(null);
  const simMinute = useRef(0);
  const fetchedMin = useRef(-1);
  const fetching = useRef(false);
  const raf = useRef(0);
  const playingRef = useRef(false);
  useEffect(() => { playingRef.current = playing; }, [playing]);

  // Лента: свой скролл + авто-прокрутка к последнему, если пользователь внизу
  const feedRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const onFeedScroll = () => {
    const el = feedRef.current; if (!el) return;
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
  };
  useEffect(() => {
    if (atBottom && feedRef.current) feedRef.current.scrollTop = feedRef.current.scrollHeight;
  }, [revealed, atBottom]);

  const hasGK = (t: Team) => t.players.some((p) => p.position === 'GK');
  const valid = home.players.length >= 11 && away.players.length >= 11 && hasGK(home) && hasGK(away);

  // счёт — только по УЖЕ показанным визуально голам (мяч дошёл до ворот)
  const hs = revealed.filter((e) => e.type === 'goal' && e.clubId === homeClubId && shownGoals.has(e.id)).length;
  const as = revealed.filter((e) => e.type === 'goal' && e.clubId && e.clubId !== homeClubId && shownGoals.has(e.id)).length;

  const homeAttacksRight = (ph: Phase) => ph === 'SECOND' || ph === 'FULL' ? false : true;

  function buildTeam(t: Team): RP[] {
    return t.players.slice(0, 11).map((p) => ({
      name: p.name, label: p.position === 'GK' ? 'GK' : initials(p.name), pos: p.position,
      bx: p.x, by: p.y, x: p.x, y: p.y, tx: p.x, ty: p.y,
    }));
  }
  function placeSides(ph: Phase) {
    const s = sim.current!;
    const hr = homeAttacksRight(ph);
    for (const p of s.home) { const ax = hr ? p.bx : 1 - p.bx; p.x = p.tx = ax; p.y = p.ty = p.by; }
    for (const p of s.away) { const ax = hr ? 1 - p.bx : p.bx; p.x = p.tx = ax; p.y = p.ty = p.by; }
    s.ball = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5, mode: 'carry' };
    s.poss = 'home'; s.carrier = 10; s.actionAt = 0;
  }

  function startMatch() {
    sim.current = { home: buildTeam(home), away: buildTeam(away), ball: { x: .5, y: .5, tx: .5, ty: .5, mode: 'carry' }, poss: 'home', carrier: 10, actionAt: 0 };
    placeSides('FIRST');
    simMinute.current = 0; fetchedMin.current = -1; setRevealed([]); setMinute(0);
    setShownGoals(new Set()); scheduledGoals.current = new Set();
    stoppageTarget.current = 0; stoppageElapsed.current = 0; setStoppageMin(0); setStoppageNotes([]);
    setPhase('FIRST'); setPlaying(true);
  }
  function resumeSecond() { stoppageTarget.current = 0; stoppageElapsed.current = 0; setStoppageMin(0); placeSides('SECOND'); setPhase('SECOND'); setPlaying(true); }

  function openSubs() { setPlaying(false); playingRef.current = false; setSubErr(null); setSubOpen(true); }
  async function confirmSub() {
    if (!selOut || !selIn || !subAction) return;
    setSubPending(true); setSubErr(null);
    const fd = new FormData();
    fd.set('fixtureId', fixtureId); fd.set('outId', selOut); fd.set('inId', selIn);
    fd.set('minute', String(Math.max(1, Math.floor(simMinute.current) || 1)));
    const res = await subAction(fd);
    setSubPending(false);
    if (!res.ok) { setSubErr(res.error ?? 'Не удалось сделать замену.'); return; }
    const outP = subField.find((p) => p.id === selOut)!; const inP = subBench.find((p) => p.id === selIn)!;
    setSubField((f) => f.map((p) => p.id === selOut ? inP : p));
    setSubBench((b) => [...b.filter((p) => p.id !== selIn), outP]);
    setSubsUsed(res.subsUsed ?? subsUsed + 1);
    setSelOut(null); setSelIn(null); setSubOpen(false);
    fetchedMin.current = -1; // будущее изменилось — перечитать события
    fetchEvents(Math.max(0, Math.floor(simMinute.current)));
  }

  // ---- события: подгружаем только до текущей минуты ----
  async function fetchEvents(upTo: number) {
    if (fetching.current) return; fetching.current = true;
    try {
      const r = await fetch(`/api/match/${fixtureId}/events?upTo=${upTo}`);
      const j = await r.json();
      if (j.events) setRevealed(j.events as REvent[]);
    } catch { /* ignore */ } finally { fetching.current = false; }
  }

  // Компенсированное время тайма — детерминированно по событиям + fixtureId (replay совпадает)
  function computeAdded(half: 1 | 2): number {
    const ev = revealedRef.current.filter((e) => (half === 1 ? e.minute <= 45 : e.minute > 45));
    const inj = ev.filter((e) => e.type === 'injury').length;
    const subs = ev.filter((e) => e.type === 'substitution').length;
    const goals = ev.filter((e) => e.type === 'goal').length;
    const cards = ev.filter((e) => e.type === 'yellow_card' || e.type === 'red_card').length;
    let h = 0; const key = fixtureId + half; for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
    const base = 1 + (Math.abs(h) % 2); // 1..2
    const n = Math.round(base + inj + subs * 0.4 + goals * 0.3 + cards * 0.2);
    return Math.max(1, Math.min(half === 1 ? 5 : 7, n));
  }

  // ---- ЧАСЫ симуляции (отдельно от рендера) ----
  useEffect(() => {
    if (phase !== 'FIRST' && phase !== 'SECOND') return;
    const stepMs = 100;
    const capHalf = phase === 'FIRST' ? 45 : 90;
    const t = setInterval(() => {
      if (!playingRef.current) return;
      const gpm = 45 / halfDur; // игровых минут в реальную секунду
      const inc = gpm * speed * (stepMs / 1000);

      if (simMinute.current >= capHalf) {
        // компенсированное время
        if (stoppageTarget.current === 0) {
          const n = computeAdded(phase === 'FIRST' ? 1 : 2);
          stoppageTarget.current = n; stoppageElapsed.current = 0;
          setMinute(capHalf); fetchEvents(capHalf);
          setStoppageNotes((prev) => prev.some((x) => x.minute === capHalf) ? prev : [...prev, { minute: capHalf, text: `Арбитр добавил ${n} мин` }]);
        }
        stoppageElapsed.current += inc;
        setStoppageMin(Math.min(stoppageTarget.current, Math.floor(stoppageElapsed.current) + 1));
        if (stoppageElapsed.current >= stoppageTarget.current) {
          stoppageTarget.current = 0; stoppageElapsed.current = 0; setStoppageMin(0);
          setPlaying(false); setPhase(phase === 'FIRST' ? 'HALF' : 'FULL');
        }
        return;
      }

      simMinute.current += inc;
      const m = Math.floor(simMinute.current);
      setMinute(m);
      if (m > fetchedMin.current) { fetchedMin.current = m; fetchEvents(m); }
    }, stepMs);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, speed, halfDur]);

  // ---- РЕНДЕР движения (rAF) ----
  useEffect(() => {
    if (phase !== 'FIRST' && phase !== 'SECOND') return;
    const loop = () => {
      if (sim.current && playingRef.current) stepSim();
      setFrame((f) => (f + 1) % 1000000);
      raf.current = requestAnimationFrame(loop);
    };
    raf.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Реакция на новый гол — сдвигаем мяч к воротам и «празднуем»
  const lastGoalId = useRef<string | null>(null);
  useEffect(() => {
    const goals = revealed.filter((e) => e.type === 'goal');
    const last = goals[goals.length - 1];
    if (last && last.id !== lastGoalId.current && sim.current) {
      lastGoalId.current = last.id;
      const scoringHome = last.clubId === homeClubId;
      const s = sim.current;
      s.poss = scoringHome ? 'home' : 'away';
      const hr = homeAttacksRight(phase);
      const atkRight = scoringHome ? hr : !hr;
      s.ball = { x: atkRight ? 0.97 : 0.03, y: 0.5, tx: 0.5, ty: 0.5, mode: 'carry' };
      s.poss = scoringHome ? 'away' : 'home'; // после гола мяч в центр, начинает пропустившая
    }
  }, [revealed, homeClubId, phase]);

  // Реакция на угловой — ставим мяч к угловому флажку и подаём в штрафную
  const lastCornerId = useRef<string | null>(null);
  useEffect(() => {
    const corners = revealed.filter((e) => e.type === 'corner');
    const last = corners[corners.length - 1];
    if (last && last.id !== lastCornerId.current && sim.current) {
      lastCornerId.current = last.id;
      const s = sim.current;
      const atkHome = last.clubId === homeClubId;
      const hr = homeAttacksRight(phase);
      const atkRight = atkHome ? hr : !hr;
      s.poss = atkHome ? 'home' : 'away';
      s.ball = { x: atkRight ? 0.98 : 0.02, y: Math.random() < 0.5 ? 0.06 : 0.94, tx: atkRight ? 0.86 : 0.14, ty: 0.5, mode: 'travel' };
    }
  }, [revealed, homeClubId, phase]);

  // Гол показываем со счётом с небольшой задержкой — сначала мяч визуально идёт
  // к воротам (реакция ниже), затем меняется счёт. Секунда игры → задержка.
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    const delay = Math.max(150, 700 / speed);
    for (const e of revealed) {
      if (e.type === 'goal' && !scheduledGoals.current.has(e.id)) {
        scheduledGoals.current.add(e.id);
        setTimeout(() => { if (mounted.current) setShownGoals((s) => { const n = new Set(s); n.add(e.id); return n; }); }, delay);
      }
    }
  }, [revealed, speed]);
  // На финале/перерыве счёт должен быть точным сразу
  useEffect(() => {
    if (phase === 'FULL' || phase === 'HALF') {
      setShownGoals(new Set(revealed.filter((e) => e.type === 'goal').map((e) => e.id)));
    }
  }, [phase, revealed]);

  // ---- один шаг симуляции (движение) ----
  function stepSim() {
    const s = sim.current!; const ball = s.ball;
    const hr = homeAttacksRight(phase);
    const teams: [RP[], 'home' | 'away', boolean][] = [[s.home, 'home', hr], [s.away, 'away', !hr]];

    // фазовое действие с мячом
    s.actionAt -= 0.016 * speed;
    if (s.actionAt <= 0) {
      s.actionAt = 0.6 + Math.random() * 0.9;
      const team = s.poss === 'home' ? s.home : s.away;
      const atkRight = s.poss === 'home' ? hr : !hr; const dir = atkRight ? 1 : -1;
      const carrier = team[s.carrier] ?? team[10];
      const r = Math.random();
      if (dir * ball.x > 0.82 && r < 0.5) {
        ball.tx = atkRight ? 0.99 : 0.01; ball.ty = 0.5; ball.mode = 'travel'; // удар
      } else if (r < 0.15) {
        s.poss = s.poss === 'home' ? 'away' : 'home'; // потеря мяча
      } else if (r < 0.6) {
        // пас вперёд ближайшему открытому партнёру
        const cand = team.map((p, i) => ({ p, i })).filter(({ p, i }) => i !== s.carrier && p.pos !== 'GK' && dir * (p.x - carrier.x) > -0.05);
        cand.sort((a, b) => Math.hypot(a.p.x - carrier.x, a.p.y - carrier.y) - Math.hypot(b.p.x - carrier.x, b.p.y - carrier.y));
        const pick = cand[Math.floor(Math.random() * Math.min(3, cand.length))] ?? cand[0];
        if (pick) { ball.tx = pick.p.x; ball.ty = pick.p.y; ball.mode = 'travel'; s.carrier = pick.i; }
      } else {
        ball.tx = clamp(carrier.x + dir * 0.1, 0.03, 0.97); ball.ty = clamp(carrier.y + (Math.random() - .5) * 0.1, 0.05, 0.95); ball.mode = 'travel';
      }
    }

    // мяч движется
    const bs = ball.mode === 'travel' ? 0.16 : 0.22;
    ball.x += (ball.tx - ball.x) * bs; ball.y += (ball.ty - ball.y) * bs;
    if (ball.mode === 'travel' && Math.hypot(ball.tx - ball.x, ball.ty - ball.y) < 0.02) {
      ball.mode = 'carry';
      if (ball.x > 0.96 || ball.x < 0.04) { // после удара — вбрасывание/от ворот, мяч к центру
        s.poss = s.poss === 'home' ? 'away' : 'home'; ball.tx = 0.5; ball.ty = 0.5; ball.mode = 'travel';
      }
    }

    // цели игроков
    for (const [team, side, atkRight] of teams) {
      const hasPoss = s.poss === side; const dir = atkRight ? 1 : -1;
      team.forEach((p, i) => {
        const bx = atkRight ? p.bx : 1 - p.bx; const by = p.by;
        if (p.pos === 'GK') {
          p.tx = atkRight ? 0.045 : 0.955;
          p.ty = clamp(0.5 + (ball.y - 0.5) * 0.55, 0.36, 0.64);
        } else {
          const shift = hasPoss ? 0.06 * dir : -0.035 * dir;
          const pull = p.pos === 'MID' ? 0.12 : p.pos === 'FWD' ? 0.16 : 0.05;
          p.tx = clamp(bx + shift + (ball.x - 0.5) * pull, 0.05, 0.95);
          p.ty = clamp(by * 0.62 + ball.y * 0.38, 0.05, 0.95);
        }
      });
      // прессинг ближайшим соперником / держание мяча носителем
      if (hasPoss) {
        const c = team[s.carrier]; if (c && c.pos !== 'GK') { c.tx = ball.x; c.ty = ball.y; }
      } else {
        let ni = -1, nd = 9; team.forEach((p, i) => { if (p.pos === 'GK') return; const d = Math.hypot(p.x - ball.x, p.y - ball.y); if (d < nd) { nd = d; ni = i; } });
        if (ni >= 0) { team[ni].tx = ball.x - dir * 0.03; team[ni].ty = ball.y; }
      }
    }

    // интерполяция позиций
    const k = 0.12;
    for (const [team] of teams) for (const p of team) { p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; }

    // разведение (анти-наложение) в px-пространстве поля
    const all = [...s.home, ...s.away];
    const PX = (x: number) => 40 + x * 970, PY = (y: number) => 40 + y * 600;
    for (let iter = 0; iter < 2; iter++) {
      for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) {
        const A = all[a], B = all[b];
        let ddx = PX(A.x) - PX(B.x), ddy = PY(A.y) - PY(B.y);
        const dist = Math.hypot(ddx, ddy) || 0.01;
        const MIN = 52;
        if (dist < MIN) {
          const push = (MIN - dist) / 2; const ux = ddx / dist, uy = ddy / dist;
          A.x = clamp(A.x + (ux * push) / 970, 0.03, 0.97); A.y = clamp(A.y + (uy * push) / 600, 0.03, 0.97);
          B.x = clamp(B.x - (ux * push) / 970, 0.03, 0.97); B.y = clamp(B.y - (uy * push) / 600, 0.03, 0.97);
        }
      }
    }
  }

  // ---- рендер игроков (пересчёт каждый кадр) ----
  // Удаления: сколько игроков убрать с поля (по открытым красным карточкам)
  const redsHome = revealed.filter((e) => e.type === 'red_card' && e.clubId === homeClubId).length;
  const redsAway = revealed.filter((e) => e.type === 'red_card' && e.clubId && e.clubId !== homeClubId).length;

  function buildPitchPlayers() {
    const s = sim.current; if (!s) return [];
    const carrierGlobal = s.poss === 'home' ? `h${s.carrier}` : `a${s.carrier}`;
    const mk = (team: RP[], side: 'h' | 'a', color: string, textColor: string, reds: number) => {
      // Убираем `reds` последних полевых игроков (команда играет в меньшинстве)
      let toRemove = reds;
      const keep = team.map((p, i) => ({ p, i })).reverse().filter(({ p }) => {
        if (toRemove > 0 && p.pos !== 'GK') { toRemove--; return false; }
        return true;
      }).reverse();
      return keep.map(({ p, i }) => ({
        id: `${side}${i}`, x: p.x, y: p.y, label: p.label, name: surname(p.name),
        color, textColor, gk: p.pos === 'GK', glow: `${side}${i}` === carrierGlobal,
      }));
    };
    return [...mk(s.home, 'h', home.color, home.textColor, redsHome), ...mk(s.away, 'a', away.color, away.textColor, redsAway)];
  }
  const pitchPlayers = buildPitchPlayers();
  const ball = sim.current?.ball;
  const FEED_TYPES = ['goal', 'yellow_card', 'red_card', 'injury', 'substitution', 'offside', 'foul', 'corner'];
  const feedItems: { id: string; minute: number; type: string; text: string }[] = [
    ...revealed.filter((e) => FEED_TYPES.includes(e.type)).map((e) => ({ id: e.id, minute: e.minute, type: e.type, text: e.text })),
    ...stoppageNotes.map((n) => ({ id: 'st' + n.minute, minute: n.minute, type: 'stoppage', text: n.text })),
  ].sort((a, b) => a.minute - b.minute); // хронологически, новое снизу
  const clockLabel = stoppageMin > 0 ? `${phase === 'FIRST' ? 45 : 90}+${stoppageMin}` : `${minute}`;

  // ---- PRE-MATCH ----
  if (phase === 'PRE') {
    return (
      <div>
        <div className="rounded-[var(--radius-lg)] border border-[var(--border)] overflow-hidden"
          style={{ background: 'linear-gradient(160deg, var(--surface-2), var(--surface))' }}>
          <div className="px-6 py-3 border-b border-[var(--border)]"><span className="eyebrow">Перед матчем</span></div>
          <div className="px-8 py-9 grid grid-cols-[1fr_auto_1fr] items-center gap-6">
            {[home, away].map((t, i) => (
              <div key={i} className={`flex flex-col items-center gap-2 text-center ${i === 0 ? '' : 'order-3'}`}>
                <ClubBadge short={t.short} primary={t.color} secondary={t.textColor} size={64} />
                <div className="font-semibold">{t.name}</div>
                <div className="text-xs text-[var(--text-muted)] tabular">{[t.formation, t.ovr != null ? `OVR ${t.ovr}` : null].filter(Boolean).join(' · ') || '—'}</div>
              </div>
            ))}
            <div className="order-2 stat-num text-2xl text-[var(--text-muted)] tracking-widest">VS</div>
          </div>

          <div className="px-8 pb-8">
            {!valid ? (
              <p className="text-center text-sm text-[var(--red)]">В стартовом составе каждой команды должен быть вратарь и 11 игроков.</p>
            ) : (
              <div className="flex flex-col items-center gap-4">
                {warnings && warnings.length > 0 && (
                  <div className="w-full max-w-md rounded-[var(--radius-md)] border border-[var(--amber)]/30 bg-[color-mix(in_srgb,var(--amber)_10%,transparent)] p-3">
                    <div className="eyebrow mb-2" style={{ color: 'var(--amber)' }}>Требует внимания</div>
                    <ul className="space-y-1">
                      {warnings.map((w, i) => (
                        <li key={i} className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
                          <span className="mt-1 w-1.5 h-1.5 rounded-full shrink-0" style={{ background: 'var(--amber)' }} />{w}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div>
                  <div className="eyebrow text-center mb-2">Длительность матча</div>
                  <div className="flex gap-1 p-1 rounded-[var(--radius-sm)] bg-[var(--surface-2)] border border-[var(--border)]">
                    {DURATION_OPTS.map((o) => (
                      <button key={o.half} onClick={() => setHalfDur(o.half)}
                        className={`px-4 h-10 rounded-[7px] text-sm font-semibold transition flex flex-col items-center leading-tight ${halfDur === o.half ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
                        <span>{o.label}</span>
                        <span className="text-[10px] font-medium opacity-70">{o.hint}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col items-center gap-2">
                  <button onClick={startMatch} className="btn btn-primary px-8"><Play size={16} /> Начать просмотр</button>
                  {instantAction && (
                    <form action={instantAction}>
                      <input type="hidden" name="fixtureId" value={fixtureId} />
                      <button className="btn btn-ghost btn-sm text-[var(--text-muted)]">Сразу к результату</button>
                    </form>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ---- ВИД МАТЧА ----
  const phaseLabel = phase === 'FIRST' ? '1-й тайм' : phase === 'HALF' ? 'Перерыв' : phase === 'SECOND' ? '2-й тайм' : 'Матч завершён';
  const live = phase === 'FIRST' || phase === 'SECOND';
  return (
    <div className="relative">
      {/* Табло + управление (компактно, одной строкой) */}
      <div className="flex items-center gap-3 bg-[var(--surface-2)] border border-[var(--border)] rounded-[var(--radius-md)] px-3 py-2 mb-3">
        <div className="flex items-center gap-2 min-w-0 flex-1 justify-end">
          <span className="font-semibold truncate hidden sm:block">{home.name}</span>
          <ClubBadge short={home.short} primary={home.color} secondary={home.textColor} size={30} />
        </div>
        <div className="text-center px-1 shrink-0">
          <div className="score-num text-2xl leading-none">{hs} : {as}</div>
          <div className="text-[11px] text-[var(--accent)] tabular mt-0.5">{clockLabel}&apos; · {phaseLabel}</div>
        </div>
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <ClubBadge short={away.short} primary={away.color} secondary={away.textColor} size={30} />
          <span className="font-semibold truncate hidden sm:block">{away.name}</span>
        </div>
        {live && (
          <div className="flex items-center gap-1.5 shrink-0 ml-1">
            <button onClick={() => setPlaying((p) => !p)} className="btn btn-secondary btn-sm px-2" aria-label={playing ? 'Пауза' : 'Продолжить'}>
              {playing ? <Pause size={15} /> : <Play size={15} />}
            </button>
            <div className="flex gap-0.5 p-0.5 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)]">
              {[1, 2, 4].map((s) => (
                <button key={s} onClick={() => setSpeed(s)}
                  className={`px-2 h-7 rounded-[6px] text-xs font-semibold ${speed === s ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>{s}x</button>
              ))}
            </div>
            {sub && subAction && (
              <button onClick={openSubs} disabled={subsUsed >= sub.max}
                className="btn btn-secondary btn-sm px-2 whitespace-nowrap"><ArrowLeftRight size={14} /> Замены {subsUsed}/{sub.max}</button>
            )}
            {instantAction && (
              <form action={instantAction}>
                <input type="hidden" name="fixtureId" value={fixtureId} />
                <button onClick={() => { setPlaying(false); playingRef.current = false; cancelAnimationFrame(raf.current); }}
                  className="btn btn-secondary btn-sm px-2 whitespace-nowrap">Показать итог</button>
              </form>
            )}
          </div>
        )}
      </div>

      {/* Поле + лента рядом (в один экран) */}
      <div className="grid lg:grid-cols-[1fr_340px] gap-3 items-stretch">
        {/* Поле */}
        <div className="relative min-w-0">
          <Pitch players={pitchPlayers} ball={ball} />
          {phase === 'HALF' && (
            <div className="absolute inset-0 grid place-items-center bg-black/70 backdrop-blur-sm rounded-xl">
              <div className="text-center">
                <div className="eyebrow mb-2">Перерыв</div>
                <div className="score-num text-4xl mb-1">{hs} : {as}</div>
                <div className="text-sm text-[var(--text-muted)] mb-5">{home.name} — {away.name}</div>
                <button onClick={resumeSecond} className="btn btn-primary">Продолжить второй тайм</button>
              </div>
            </div>
          )}
          {phase === 'FULL' && (
            <div className="absolute inset-0 grid place-items-center bg-black/75 backdrop-blur-sm rounded-xl">
              <div className="text-center">
                <div className="eyebrow mb-2">Матч завершён</div>
                <div className="score-num text-5xl mb-3">{hs} : {as}</div>
                {myClubId && (() => {
                  const my = myClubId === homeClubId ? hs : as; const opp = myClubId === homeClubId ? as : hs;
                  const reward = my > opp ? MATCH_WIN_REWARD : my === opp ? MATCH_DRAW_REWARD : MATCH_LOSS_REWARD;
                  return <div className="text-sm text-[var(--accent)]">Доход за матч +{formatMoney(reward)}</div>;
                })()}
              </div>
            </div>
          )}
        </div>

        {/* Лента событий — свой скролл, высота как у поля */}
        <div className="relative rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)] flex flex-col lg:h-auto min-h-[240px]">
          <div className="px-4 py-2.5 border-b border-[var(--border)] flex items-center justify-between shrink-0">
            <span className="eyebrow">Ход матча</span>
            <span className="text-[11px] text-[var(--text-muted)] tabular">{clockLabel}&apos;</span>
          </div>
          <div ref={feedRef} onScroll={onFeedScroll}
            className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-1.5">
            {feedItems.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)] py-3 px-1">{live ? 'Идёт матч…' : 'Событий пока нет.'}</p>
            ) : feedItems.map((e) => {
              const meta = EVENT_META[e.type] ?? { Icon: Target, color: 'var(--text-muted)' };
              const Icon = meta.Icon;
              return (
                <div key={e.id}
                  className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] ${e.type === 'goal' ? 'border border-[var(--accent-border)]' : 'border border-[var(--border)]'}`}
                  style={{ background: e.type === 'goal' ? 'var(--accent-soft)' : 'var(--surface-2)', animation: 'fadeIn .25s ease' }}>
                  <span className="w-6 text-right tabular text-[var(--text-muted)] shrink-0">{e.minute}&apos;</span>
                  <Icon size={14} className="shrink-0" style={{ color: meta.color }} fill={meta.fill ? meta.color : 'none'} />
                  <span className={e.type === 'goal' ? 'font-semibold' : ''}>{e.text.replace(/^\d+'\s*/, '')}</span>
                </div>
              );
            })}
          </div>
          {!atBottom && (
            <button onClick={() => { if (feedRef.current) feedRef.current.scrollTop = feedRef.current.scrollHeight; }}
              className="absolute bottom-2 left-1/2 -translate-x-1/2 btn btn-secondary btn-sm shadow-lg z-10">
              К последнему ↓
            </button>
          )}
        </div>
      </div>

      {/* Живая статистика (из открытых событий, без спойлера) */}
      {(phase === 'FIRST' || phase === 'SECOND' || phase === 'HALF') && (
        <LiveStatStrip ls={liveStats(revealed, homeClubId)} homeColor={home.color} awayColor={away.color} />
      )}

      {/* Статистика — только после финала */}
      {phase === 'FULL' && stats && (
        <div className="mt-6">
          <h3 className="mb-3">Статистика матча</h3>
          <div className="space-y-3">
            {([['Владение, %', 'possession', true], ['Удары', 'shots'], ['В створ', 'onTarget'], ['Угловые', 'corners'], ['Фолы', 'fouls'], ['Офсайды', 'offsides']] as const).map(([label, k, bar]) => {
              const h = stats.home[k] ?? 0, a = stats.away[k] ?? 0; const total = h + a || 1; const hp = Math.round((h / total) * 100);
              return (
                <div key={k}>
                  <div className="flex justify-between text-sm mb-1"><span className="font-semibold tabular">{h}</span><span className="text-[var(--text-muted)] text-xs">{label}</span><span className="font-semibold tabular">{a}</span></div>
                  <div className="flex h-1.5 rounded-full overflow-hidden bg-white/10">
                    <div style={{ width: `${bar ? h : hp}%`, background: home.color }} />
                    <div style={{ width: `${bar ? a : 100 - hp}%`, background: away.color }} className="ml-auto" />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {phase === 'FULL' && (
        <div className="mt-6 flex gap-3">
          {finishAction ? (
            <>
              <Link href="/dashboard/table" className="btn btn-secondary flex-1 justify-center">Таблица</Link>
              <form action={finishAction} className="flex-1">
                <input type="hidden" name="fixtureId" value={fixtureId} />
                <button className="btn btn-primary w-full justify-center">К отчёту <ChevronRight size={16} /></button>
              </form>
            </>
          ) : reportHref ? (
            <>
              <Link href="/dashboard/table" className="btn btn-secondary flex-1 justify-center">Таблица</Link>
              <Link href={reportHref} className="btn btn-primary flex-1 justify-center">К отчёту <ChevronRight size={16} /></Link>
            </>
          ) : (
            <>
              <Link href="/dashboard/table" className="btn btn-secondary flex-1 justify-center">Таблица</Link>
              <Link href="/dashboard/match" className="btn btn-primary flex-1 justify-center">Сыграть ещё <ChevronRight size={16} /></Link>
            </>
          )}
        </div>
      )}

      {/* Панель ручных замен */}
      {subOpen && sub && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 backdrop-blur-sm p-4" onClick={() => setSubOpen(false)}>
          <div className="w-full max-w-md rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--surface)] p-5 max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="flex items-center gap-2"><ArrowLeftRight size={16} className="text-[var(--accent)]" /> Замена</h3>
              <span className="eyebrow">{subsUsed}/{sub.max}</span>
            </div>

            <div className="eyebrow mb-1.5">Основа — кого убрать</div>
            <div className="grid grid-cols-2 gap-1.5 mb-3">
              {subField.map((p) => (
                <button key={p.id} onClick={() => setSelOut(selOut === p.id ? null : p.id)}
                  className={`flex items-center gap-2 rounded-[var(--radius-sm)] border px-2.5 py-1.5 text-left text-sm ${selOut === p.id ? 'border-[var(--accent-border)]' : 'border-[var(--border)] hover:bg-[var(--surface-hover)]'}`}
                  style={selOut === p.id ? { background: 'var(--accent-soft)' } : undefined}>
                  <span className="eyebrow text-[10px] w-8">{p.pos}</span>
                  <span className="flex-1 truncate">{p.name}</span>
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: fitColor(p.fitness) }} />
                  <span className="tabular text-[11px]" style={{ color: fitColor(p.fitness) }}>{Math.round(p.fitness)}</span>
                </button>
              ))}
            </div>

            <div className="eyebrow mb-1.5">Запас — кого выпустить</div>
            <div className="grid grid-cols-2 gap-1.5 mb-4">
              {subBench.length === 0 ? <p className="text-xs text-[var(--text-muted)] col-span-2">Нет доступных запасных.</p> : subBench.map((p) => (
                <button key={p.id} onClick={() => setSelIn(selIn === p.id ? null : p.id)}
                  className={`flex items-center gap-2 rounded-[var(--radius-sm)] border px-2.5 py-1.5 text-left text-sm ${selIn === p.id ? 'border-[var(--accent-border)]' : 'border-[var(--border)] hover:bg-[var(--surface-hover)]'}`}
                  style={selIn === p.id ? { background: 'var(--accent-soft)' } : undefined}>
                  <span className="eyebrow text-[10px] w-8">{p.pos}</span>
                  <span className="flex-1 truncate">{p.name}</span>
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: fitColor(p.fitness) }} />
                  <span className="tabular text-[11px]" style={{ color: fitColor(p.fitness) }}>{Math.round(p.fitness)}</span>
                </button>
              ))}
            </div>

            {selOut && selIn && (
              <div className="flex items-center justify-center gap-2 text-sm mb-3">
                <span>{subField.find((p) => p.id === selOut)?.name}</span>
                <ArrowLeftRight size={15} className="text-[var(--accent)]" />
                <span>{subBench.find((p) => p.id === selIn)?.name}</span>
              </div>
            )}
            {subErr && <div className="text-sm text-[var(--red)] mb-2">{subErr}</div>}
            <div className="flex gap-2">
              <button onClick={() => setSubOpen(false)} className="btn btn-secondary flex-1 justify-center">Закрыть</button>
              <button onClick={confirmSub} disabled={!selOut || !selIn || subPending || subsUsed >= sub.max} className="btn btn-primary flex-1 justify-center">
                {subPending ? 'Замена…' : 'Подтвердить'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

type LiveSide = { shots: number; onTarget: number; corners: number; fouls: number; offsides: number };
function LiveStatStrip({ ls, homeColor, awayColor }: { ls: { h: LiveSide; a: LiveSide }; homeColor: string; awayColor: string }) {
  const rows: [string, keyof LiveSide][] = [
    ['Удары', 'shots'], ['В створ', 'onTarget'], ['Угловые', 'corners'], ['Фолы', 'fouls'], ['Офсайды', 'offsides'],
  ];
  return (
    <div className="mt-3 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3">
      <div className="eyebrow mb-2.5">Статистика по ходу</div>
      <div className="space-y-2">
        {rows.map(([label, k]) => {
          const h = ls.h[k], a = ls.a[k]; const total = h + a || 1;
          return (
            <div key={k}>
              <div className="flex justify-between text-xs mb-1">
                <span className="tabular font-semibold">{h}</span>
                <span className="text-[var(--text-muted)]">{label}</span>
                <span className="tabular font-semibold">{a}</span>
              </div>
              <div className="flex h-1.5 rounded-full overflow-hidden bg-white/10">
                <div style={{ width: `${(h / total) * 100}%`, background: homeColor }} />
                <div style={{ width: `${(a / total) * 100}%`, background: awayColor }} className="ml-auto" />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
