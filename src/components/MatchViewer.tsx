'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Play, Pause, ChevronRight } from 'lucide-react';
import Pitch from './Pitch';
import { ClubBadge } from './ui';
import { MATCH_WIN_REWARD, MATCH_DRAW_REWARD, MATCH_LOSS_REWARD } from '@/lib/game/economy';
import { formatMoney } from './ui';

type SnapPlayer = { name: string; x: number; y: number; position: string };
type Team = { name: string; short: string; color: string; textColor: string; formation: string | null; ovr: number | null; players: SnapPlayer[] };
type REvent = { id: string; minute: number; type: string; clubId: string | null; text: string };
type Phase = 'PRE' | 'FIRST' | 'HALF' | 'SECOND' | 'FULL';

type RP = { name: string; label: string; pos: string; bx: number; by: number; x: number; y: number; tx: number; ty: number };
type Sim = {
  home: RP[]; away: RP[];
  ball: { x: number; y: number; tx: number; ty: number; mode: 'carry' | 'travel' };
  poss: 'home' | 'away'; carrier: number; actionAt: number;
};

const HALF_OPTS = [{ label: '2 мин', v: 120 }, { label: '5 мин', v: 300 }, { label: '10 мин', v: 600 }];
const initials = (name: string) => { const p = name.trim().split(/\s+/); return ((p[0]?.[0] ?? '') + (p[1]?.[0] ?? '')).toUpperCase() || (p[0]?.[0] ?? '?').toUpperCase(); };
const surname = (name: string) => name.trim().split(/\s+/).slice(-1)[0] ?? '';
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export default function MatchViewer({
  fixtureId, homeClubId, myClubId, home, away, stats, warnings, roundResultsHref,
}: {
  fixtureId: string; homeClubId: string; myClubId: string | null;
  home: Team; away: Team;
  stats?: { home: Record<string, number>; away: Record<string, number> } | null;
  warnings?: string[];
  roundResultsHref?: string;
}) {
  const [phase, setPhase] = useState<Phase>('PRE');
  const [halfDur, setHalfDur] = useState(300);
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [minute, setMinute] = useState(0);
  const [revealed, setRevealed] = useState<REvent[]>([]);
  const [, setFrame] = useState(0);

  const sim = useRef<Sim | null>(null);
  const simMinute = useRef(0);
  const fetchedMin = useRef(-1);
  const fetching = useRef(false);
  const raf = useRef(0);
  const playingRef = useRef(false);
  useEffect(() => { playingRef.current = playing; }, [playing]);

  const hasGK = (t: Team) => t.players.some((p) => p.position === 'GK');
  const valid = home.players.length >= 11 && away.players.length >= 11 && hasGK(home) && hasGK(away);

  // счёт из открытых голов
  const hs = revealed.filter((e) => e.type === 'goal' && e.clubId === homeClubId).length;
  const as = revealed.filter((e) => e.type === 'goal' && e.clubId && e.clubId !== homeClubId).length;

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
    setPhase('FIRST'); setPlaying(true);
  }
  function resumeSecond() { placeSides('SECOND'); setPhase('SECOND'); setPlaying(true); }

  // ---- события: подгружаем только до текущей минуты ----
  async function fetchEvents(upTo: number) {
    if (fetching.current) return; fetching.current = true;
    try {
      const r = await fetch(`/api/match/${fixtureId}/events?upTo=${upTo}`);
      const j = await r.json();
      if (j.events) setRevealed(j.events as REvent[]);
    } catch { /* ignore */ } finally { fetching.current = false; }
  }

  // ---- ЧАСЫ симуляции (отдельно от рендера) ----
  useEffect(() => {
    if (phase !== 'FIRST' && phase !== 'SECOND') return;
    const stepMs = 100;
    const t = setInterval(() => {
      if (!playingRef.current) return;
      const gpm = 45 / halfDur; // игровых минут в реальную секунду
      simMinute.current += gpm * speed * (stepMs / 1000);
      const capHalf = phase === 'FIRST' ? 45 : 90;
      if (simMinute.current >= capHalf) {
        simMinute.current = capHalf; setMinute(capHalf);
        fetchEvents(capHalf); setPlaying(false);
        setPhase(phase === 'FIRST' ? 'HALF' : 'FULL');
        return;
      }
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
  function buildPitchPlayers() {
    const s = sim.current; if (!s) return [];
    const carrierGlobal = s.poss === 'home' ? `h${s.carrier}` : `a${s.carrier}`;
    const mk = (team: RP[], side: 'h' | 'a', color: string, textColor: string) =>
      team.map((p, i) => ({
        id: `${side}${i}`, x: p.x, y: p.y, label: p.label, name: surname(p.name),
        color, textColor, gk: p.pos === 'GK', glow: `${side}${i}` === carrierGlobal,
      }));
    return [...mk(s.home, 'h', home.color, home.textColor), ...mk(s.away, 'a', away.color, away.textColor)];
  }
  const pitchPlayers = buildPitchPlayers();
  const ball = sim.current?.ball;
  const keyEvents = revealed.filter((e) => ['goal', 'yellow_card', 'red_card', 'injury', 'substitution'].includes(e.type)).slice().reverse();
  const EVENT_ICON: Record<string, string> = { goal: '⚽', yellow_card: '🟨', red_card: '🟥', injury: '🚑', substitution: '🔁' };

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
                  <div className="eyebrow text-center mb-2">Длительность тайма</div>
                  <div className="flex gap-1 p-1 rounded-[var(--radius-sm)] bg-[var(--surface-2)] border border-[var(--border)]">
                    {HALF_OPTS.map((o) => (
                      <button key={o.v} onClick={() => setHalfDur(o.v)}
                        className={`px-4 h-9 rounded-[7px] text-sm font-semibold transition ${halfDur === o.v ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
                        {o.label}
                      </button>
                    ))}
                  </div>
                </div>
                <button onClick={startMatch} className="btn btn-primary px-8">Начать матч</button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ---- ВИД МАТЧА ----
  const phaseLabel = phase === 'FIRST' ? '1-й тайм' : phase === 'HALF' ? 'Перерыв' : phase === 'SECOND' ? '2-й тайм' : 'Матч завершён';
  return (
    <div className="relative">
      {/* Табло */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 bg-[var(--surface-2)] border border-[var(--border)] rounded-[var(--radius-md)] p-3 mb-3">
        <div className="flex items-center gap-2.5 justify-start min-w-0">
          <ClubBadge short={home.short} primary={home.color} secondary={home.textColor} size={34} />
          <span className="font-semibold truncate">{home.name}</span>
        </div>
        <div className="text-center px-2">
          <div className="score-num text-3xl">{hs} : {as}</div>
          <div className="text-[11px] text-[var(--accent)] tabular mt-0.5">{minute}&apos; · {phaseLabel}</div>
        </div>
        <div className="flex items-center gap-2.5 justify-end min-w-0">
          <span className="font-semibold truncate text-right">{away.name}</span>
          <ClubBadge short={away.short} primary={away.color} secondary={away.textColor} size={34} />
        </div>
      </div>

      {/* Поле */}
      <div className="relative">
        <Pitch players={pitchPlayers} ball={ball} />

        {/* Перерыв */}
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

        {/* Финал */}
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

      {/* Управление */}
      {(phase === 'FIRST' || phase === 'SECOND') && (
        <div className="flex items-center gap-2 mt-3">
          <button onClick={() => setPlaying((p) => !p)} className="btn btn-secondary btn-sm">
            {playing ? <><Pause size={15} /> Пауза</> : <><Play size={15} /> Продолжить</>}
          </button>
          <div className="flex gap-1 p-0.5 rounded-[var(--radius-sm)] bg-[var(--surface-2)] border border-[var(--border)] ml-auto">
            {[1, 2, 4].map((s) => (
              <button key={s} onClick={() => setSpeed(s)}
                className={`px-3 h-8 rounded-[7px] text-xs font-semibold ${speed === s ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'}`}>
                {s}x
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Лента событий */}
      <div className="mt-5">
        <h3 className="mb-2">Ход матча</h3>
        {keyEvents.length === 0 ? (
          <p className="text-sm text-[var(--text-muted)] py-3">{phase === 'FIRST' || phase === 'SECOND' ? 'Идёт матч…' : 'Событий пока нет.'}</p>
        ) : (
          <ol className="space-y-1.5">
            {keyEvents.map((e, idx) => (
              <li key={e.id}
                className={`flex items-start gap-3 rounded-lg px-3 py-2 text-sm ${e.type === 'goal' ? 'border border-[var(--accent-border)]' : 'border border-[var(--border)]'}`}
                style={{ background: e.type === 'goal' ? 'var(--accent-soft)' : 'var(--surface)', animation: idx === 0 ? 'fadeIn .25s ease' : undefined }}>
                <span className="w-7 text-right tabular text-[var(--text-muted)]">{e.minute}&apos;</span>
                <span>{EVENT_ICON[e.type] ?? '•'}</span>
                <span className={e.type === 'goal' ? 'font-semibold' : ''}>{e.text.replace(/^\d+'\s*/, '')}</span>
              </li>
            ))}
          </ol>
        )}
      </div>

      {/* Статистика — только после финала */}
      {phase === 'FULL' && stats && (
        <div className="mt-6">
          <h3 className="mb-3">Статистика матча</h3>
          <div className="space-y-3">
            {([['Владение, %', 'possession', true], ['Удары', 'shots'], ['В створ', 'onTarget'], ['Угловые', 'corners'], ['Фолы', 'fouls']] as const).map(([label, k, bar]) => {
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
          {roundResultsHref ? (
            <>
              <Link href="/dashboard/table" className="btn btn-secondary flex-1 justify-center">Таблица</Link>
              <Link href={roundResultsHref} className="btn btn-primary flex-1 justify-center">Результаты тура <ChevronRight size={16} /></Link>
            </>
          ) : (
            <>
              <Link href="/dashboard/table" className="btn btn-secondary flex-1 justify-center">Таблица</Link>
              <Link href="/dashboard/match" className="btn btn-primary flex-1 justify-center">Сыграть ещё <ChevronRight size={16} /></Link>
            </>
          )}
        </div>
      )}
    </div>
  );
}
