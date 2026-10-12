'use client';

// 2D-рендерер матча: анимация поверх authoritative-состояния.
// Он НЕ решает исход — только визуализирует владение/пас/удар/движение и
// раскрывает события синхронно (гол — только когда мяч визуально дошёл до ворот).
// Физика движения — в чистом модуле fieldSim (покрыт тестами).
import { useEffect, useRef, useState, useMemo } from 'react';
import Pitch from './Pitch';
import { buildTimeline, revealedAt, nextPendingGoal, actionId, type EngineEvent } from '@/lib/game/visualActions';
import { buildSim, kickoff, startShot, applyEvent, stepMovement, type FP, type RP, type Sim, type Side } from '@/lib/game/fieldSim';

export type { FP };
export type FieldEvent = EngineEvent;
export type RevealState = { minute: number; hs: number; as: number; revealed: FieldEvent[] };

export default function MatchField({
  home, away, homeClubId, homeColor, homeTextColor, awayColor, awayTextColor,
  events, targetMinute, secondHalf, seed, paused = false, finished = false, speed = 1, onReveal, onSelect,
}: {
  home: FP[]; away: FP[]; homeClubId: string; homeColor: string; homeTextColor: string; awayColor: string; awayTextColor: string;
  events: FieldEvent[]; targetMinute: number; secondHalf: boolean; seed: number;
  paused?: boolean; speed?: number;
  finished?: boolean; // матч окончен: анимация останавливается, поле замирает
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
  const shotAnim = useRef<{ id: string; until: number; scoring: Side } | null>(null);
  const lastReveal = useRef('');
  const handled = useRef<Set<string>>(new Set());                 // уже показанные события (не голы)
  const badges = useRef<Map<string, Badge>>(new Map());           // карточки над игроками
  const rng = useRef(mulberry32(seed));

  // Визуальный таймлайн + карта id→исходное событие (для onReveal в engine-форме).
  const timeline = useMemo(() => buildTimeline(events, homeClubId), [events, homeClubId]);
  const evById = useMemo(() => {
    const m = new Map<string, FieldEvent>();
    events.forEach((e, i) => m.set(actionId(e, i), e));
    return m;
  }, [events]);

  const homeRight = !secondHalf; // 1-й тайм home атакует вправо, 2-й — влево

  // Пересобираем составы при замене и при смене сторон в перерыве.
  const homeIds = home.map((p) => p.id).join(',');
  const awayIds = away.map((p) => p.id).join(',');
  useEffect(() => {
    sim.current = buildSim(home, away, homeRight, sim.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeIds, awayIds, secondHalf]);

  function advance(dt: number, now: number) {
    const s = sim.current;
    if (paused || !s) return;
    const ctx = { speed, homeRight, rng: rng.current };
    // Клок поля идёт со скоростью сервера (speed игровых минут в секунду) и
    // держится в пределах ~1 минуты позади него: этот буфер нужен, чтобы гол
    // показывался после анимации удара. Отставание сверх буфера догоняется плавно
    // (раньше часы шли вдвое медленнее и лента отставала на ~6 минут).
    const behind = targetMinute - playMin.current;
    const gpm = speed + Math.max(0, behind - 1) * 1.5; // игровых минут в секунду
    playMin.current = Math.min(targetMinute, playMin.current + gpm * dt);
    const pm = playMin.current;

    // Голы: раскрываем ТОЛЬКО после анимации удара.
    if (!shotAnim.current) {
      const goal = nextPendingGoal(timeline, pm, revealedGoals.current);
      if (goal) {
        const scoring: Side = goal.side === 'home' ? 'home' : 'away';
        startShot(s, scoring, ctx);
        shotAnim.current = { id: goal.id, until: now + 900 / speed, scoring };
      }
    } else if (now >= shotAnim.current.until) {
      revealedGoals.current.add(shotAnim.current.id);
      kickoff(s, shotAnim.current.scoring === 'home' ? 'away' : 'home'); // разыгрывает пропустившая команда
      shotAnim.current = null;
    }

    // Прочие события (удары, сейвы, угловые, офсайды, фолы, карточки) — по одному,
    // когда нет гола в очереди и мяч не в полёте после удара.
    const goalPending = !!nextPendingGoal(timeline, pm, revealedGoals.current);
    if (!shotAnim.current && !goalPending && s.ball.mode !== 'shot') {
      const ev = timeline.find((a) => !a.commitsScore && a.gameMinute <= pm && !handled.current.has(a.id));
      if (ev) {
        handled.current.add(ev.id);
        if (pm - ev.gameMinute <= 2) { // при быстрой перемотке старые события не анимируем
          if (ev.type === 'YELLOW_CARD' || ev.type === 'RED_CARD') {
            if (ev.playerId) badges.current.set(ev.playerId, { kind: ev.type === 'RED_CARD' ? 'red' : 'yellow', until: now + 3000 / speed });
          } else applyEvent(s, ev.type, ev.side, ev.playerId, ctx);
        }
      }
    }

    stepMovement(s, dt, ctx);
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

  // Свежие ссылки на advance и пропсы держим в ref (обновляются в эффекте, не в
  // render), чтобы RAF-цикл запускался один раз и не читал устаревшие значения.
  useEffect(() => {
    advanceRef.current = advance;
    viewPropsRef.current = { home, away, homeColor, homeTextColor, awayColor, awayTextColor, onSelect };
  });

  // Единственный RAF-цикл. Физика — по dt; коммит вида в state троттлится (~33fps).
  // После финального свистка цикл не запускается: рисуем один статичный кадр и стоп.
  useEffect(() => {
    if (finished) {
      const id = requestAnimationFrame(() => { if (sim.current) setView(buildView(sim.current, viewPropsRef.current, badges.current, performance.now())); });
      return () => cancelAnimationFrame(id);
    }
    let last = performance.now(); let lastCommit = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      advanceRef.current(dt, now);
      if (now - lastCommit >= 30 && sim.current) { lastCommit = now; setView(buildView(sim.current, viewPropsRef.current, badges.current, now)); }
      raf.current = requestAnimationFrame(loop);
    };
    raf.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf.current);
  }, [finished]);

  return <Pitch players={view.players} ball={view.ball} />;
}

type ViewProps = { home: FP[]; away: FP[]; homeColor: string; homeTextColor: string; awayColor: string; awayTextColor: string; onSelect?: (id: string) => void };
type Badge = { kind: 'yellow' | 'red'; until: number };
type Token = { id: string; x: number; y: number; label: string; name: string; color: string; textColor: string; gk: boolean; glow: boolean; warn: boolean; badge?: 'yellow' | 'red'; onClick?: (id: string) => void };
type View = { players: Token[]; ball?: { x: number; y: number; mode: string } };

function buildView(s: Sim, vp: ViewProps, badges: Map<string, Badge>, now: number): View {
  for (const [id, b] of badges) if (b.until <= now) badges.delete(id);
  // Подсветка только у владельца мяча (и не во время полёта паса/удара).
  const glowId = s.ball.mode === 'carry' ? s.carrierId : null;
  const staMap = new Map([...vp.home, ...vp.away].map((p) => [p.id, p.stamina ?? 100]));
  const mk = (team: RP[], color: string, text: string): Token[] => team.map((p) => ({ id: p.id, x: p.x, y: p.y, label: p.label, name: p.name, color, textColor: text, gk: p.group === 'GK', glow: p.id === glowId, warn: (staMap.get(p.id) ?? 100) < 30, badge: badges.get(p.id)?.kind, onClick: vp.onSelect }));
  return { players: [...mk(s.home, vp.homeColor, vp.homeTextColor), ...mk(s.away, vp.awayColor, vp.awayTextColor)], ball: { x: s.ball.x, y: s.ball.y, mode: s.ball.mode === 'carry' ? 'carry' : 'travel' } };
}

function mulberry32(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
