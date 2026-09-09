'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Play, Pause, ArrowLeftRight, Goal, Square, HeartPulse, Flag, CornerUpRight, ShieldAlert, Clock, Target, Loader, type LucideIcon } from 'lucide-react';
import Pitch from './Pitch';
import { ClubBadge } from './ui';
import { createClient } from '@/lib/supabase/client';

type TeamMeta = { name: string; short: string; color: string; textColor: string; ovr: number | null };
type PanelP = { id: string; name: string; pos: string; stamina: number; rating: number };
type Snapshot = {
  minute: number; period: string; inStoppage: boolean; stoppageMin: number; scoreHome: number; scoreAway: number; status: string;
  home: { subsUsed: number; onField: PanelP[]; bench: PanelP[] };
  away: { subsUsed: number; onField: PanelP[]; bench: PanelP[] };
  events: { minute: number; type: string; clubId: string | null; playerId: string | null; text: string; stoppage?: number }[];
};

const EVENT_META: Record<string, { Icon: LucideIcon; color: string; fill?: boolean }> = {
  goal: { Icon: Goal, color: 'var(--accent)' }, yellow_card: { Icon: Square, color: '#f2b84b', fill: true },
  red_card: { Icon: Square, color: 'var(--red)', fill: true }, injury: { Icon: HeartPulse, color: 'var(--red)' },
  substitution: { Icon: ArrowLeftRight, color: 'var(--text-secondary)' }, offside: { Icon: Flag, color: 'var(--text-secondary)' },
  foul: { Icon: ShieldAlert, color: 'var(--text-muted)' }, corner: { Icon: CornerUpRight, color: 'var(--text-secondary)' }, stoppage: { Icon: Clock, color: 'var(--text-muted)' },
};
const FEED = ['goal', 'yellow_card', 'red_card', 'injury', 'substitution', 'offside', 'foul', 'corner', 'stoppage'];
const fitColor = (f: number) => f >= 75 ? 'var(--accent)' : f >= 55 ? 'var(--text-secondary)' : f >= 40 ? '#f2b84b' : 'var(--red)';
const surname = (n: string) => n.trim().split(/\s+/).slice(-1)[0] || n;

// Расстановка on-field игроков по группам (тактическая доска). home атакует вправо.
function positioned(players: PanelP[], side: 'home' | 'away', color: string, textColor: string, jitter: number) {
  const grp = (p: PanelP) => p.pos === 'GK' ? 'GK' : ['LB', 'CB', 'RB', 'LWB', 'RWB'].includes(p.pos) ? 'DEF' : ['LW', 'RW', 'CF', 'ST'].includes(p.pos) ? 'FWD' : 'MID';
  const rows: Record<string, PanelP[]> = { GK: [], DEF: [], MID: [], FWD: [] };
  for (const p of players) rows[grp(p)].push(p);
  const depth: Record<string, number> = side === 'home' ? { GK: 0.06, DEF: 0.26, MID: 0.46, FWD: 0.66 } : { GK: 0.94, DEF: 0.74, MID: 0.54, FWD: 0.34 };
  const out: { id: string; x: number; y: number; label: string; name: string; color: string; textColor: string; gk: boolean }[] = [];
  for (const g of ['GK', 'DEF', 'MID', 'FWD']) {
    const list = rows[g]; const n = list.length;
    list.forEach((p, i) => {
      const y = n === 1 ? 0.5 : 0.16 + (i / (n - 1)) * 0.68;
      const jx = (Math.sin((p.id.charCodeAt(0) + jitter) * 1.3) * 0.012);
      const jy = (Math.cos((p.id.charCodeAt(1 % p.id.length) + jitter) * 1.1) * 0.02);
      out.push({ id: p.id, x: Math.max(0.04, Math.min(0.96, depth[g] + jx)), y: Math.max(0.06, Math.min(0.94, y + jy)), label: p.pos, name: surname(p.name), color, textColor, gk: g === 'GK' });
    });
  }
  return out;
}

export default function LiveMatch({
  fixtureId, mySide, hvh, home, away, initial, advanceAction, commandAction, finalizeAction, controlAction,
}: {
  fixtureId: string; mySide: 'home' | 'away'; hvh: boolean; home: TeamMeta; away: TeamMeta; initial: Snapshot;
  advanceAction: (fixtureId: string) => Promise<Snapshot | null>;
  commandAction: (fixtureId: string, outId: string, inId: string) => Promise<{ ok: boolean; error?: string }>;
  finalizeAction: (fixtureId: string) => Promise<{ ok: boolean }>;
  controlAction: (fixtureId: string, rate?: number, paused?: boolean) => Promise<{ ok: boolean }>;
}) {
  const router = useRouter();
  const [snap, setSnap] = useState<Snapshot>(initial);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [finalizing, setFinalizing] = useState(false);
  const [tick, setTick] = useState(0);
  const [subOpen, setSubOpen] = useState(false);
  const [selOut, setSelOut] = useState<string | null>(null);
  const [selIn, setSelIn] = useState<string | null>(null);
  const [subErr, setSubErr] = useState<string | null>(null);
  const [subPending, setSubPending] = useState(false);

  const busy = useRef(false);
  const done = snap.period === 'FULL' || snap.status === 'COMPLETED';

  const pump = async () => {
    if (busy.current) return;
    busy.current = true;
    try { const s = await advanceAction(fixtureId); if (s) setSnap(s); }
    finally { busy.current = false; }
  };

  // Часы: раз в 800мс просим сервер продвинуть матч ПО СЕРВЕРНОМУ ВРЕМЕНИ.
  // Число клиентов/вкладок не влияет на скорость — сервер считает от elapsed.
  useEffect(() => {
    if (done) return;
    const t = setInterval(() => { void pump(); }, 800);
    void pump();
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixtureId, done]);

  // Realtime: изменение сессии (гол/замена/соперник/финал) → немедленный re-fetch.
  useEffect(() => {
    if (done) return;
    const sb = createClient();
    const ch = sb.channel(`session-${fixtureId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'match_sessions', filter: `fixture_id=eq.${fixtureId}` }, () => { void pump(); })
      .subscribe();
    return () => { sb.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fixtureId, done]);

  // Лёгкое «дыхание» расстановки
  useEffect(() => { if (done) return; const t = setInterval(() => setTick((x) => x + 1), 900); return () => clearInterval(t); }, [done]);

  const clock = snap.inStoppage ? `${snap.period === 'FIRST' ? 45 : 90}+${snap.stoppageMin}` : `${snap.minute}`;
  const phaseLabel = snap.period === 'FIRST' ? '1-й тайм' : snap.period === 'SECOND' ? '2-й тайм' : 'Матч завершён';
  const mine = snap[mySide];
  const pitchPlayers = [...positioned(snap.home.onField, 'home', home.color, home.textColor, tick), ...positioned(snap.away.onField, 'away', away.color, away.textColor, tick + 7)];
  const feed = snap.events.filter((e) => FEED.includes(e.type));

  async function confirmSub() {
    if (!selOut || !selIn) return;
    setSubPending(true); setSubErr(null);
    const res = await commandAction(fixtureId, selOut, selIn);
    setSubPending(false);
    if (!res.ok) { setSubErr(res.error ?? 'Не удалось.'); return; }
    setSelOut(null); setSelIn(null); setSubOpen(false);
    await pump(); // подтянуть состояние (замена применится на ближайшем шаге)
  }
  async function toReport() {
    setFinalizing(true);
    await finalizeAction(fixtureId);
    router.push(`/dashboard/match/${fixtureId}/report`);
  }

  return (
    <div className="relative">
      {/* Табло + управление */}
      <div className="flex items-center gap-3 bg-[var(--surface-2)] border border-[var(--border)] rounded-[var(--radius-md)] px-3 py-2 mb-3">
        <div className="flex items-center gap-2 min-w-0 flex-1 justify-end">
          <span className="font-semibold truncate hidden sm:block">{home.name}{mySide === 'home' && <span className="ml-1 text-[10px] text-[var(--accent)] font-bold">ВЫ</span>}</span>
          <ClubBadge short={home.short} primary={home.color} secondary={home.textColor} size={30} />
        </div>
        <div className="text-center px-1 shrink-0">
          <div className="score-num text-2xl leading-none">{snap.scoreHome} : {snap.scoreAway}</div>
          <div className="text-[11px] text-[var(--accent)] tabular mt-0.5">{clock}&apos; · {phaseLabel}</div>
        </div>
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <ClubBadge short={away.short} primary={away.color} secondary={away.textColor} size={30} />
          <span className="font-semibold truncate hidden sm:block">{away.name}{mySide === 'away' && <span className="ml-1 text-[10px] text-[var(--accent)] font-bold">ВЫ</span>}</span>
        </div>
        {!done && (
          <div className="flex items-center gap-1.5 shrink-0 ml-1">
            {!hvh && (
              <>
                <button onClick={() => { const np = playing; setPlaying(!np); void controlAction(fixtureId, undefined, np); }} className="btn btn-secondary btn-sm px-2">{playing ? <Pause size={15} /> : <Play size={15} />}</button>
                <div className="flex gap-0.5 p-0.5 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)]">
                  {[1, 2, 4].map((s) => <button key={s} onClick={() => { setSpeed(s); void controlAction(fixtureId, s); }} className={`px-2 h-7 rounded-[6px] text-xs font-semibold ${speed === s ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'text-[var(--text-secondary)]'}`}>{s}x</button>)}
                </div>
              </>
            )}
            <button onClick={() => { setSubErr(null); setSubOpen(true); }} disabled={mine.subsUsed >= 5}
              className="btn btn-secondary btn-sm px-2 whitespace-nowrap"><ArrowLeftRight size={14} /> Замены {mine.subsUsed}/5</button>
          </div>
        )}
      </div>

      {/* Поле + лента */}
      <div className="grid lg:grid-cols-[1fr_340px] gap-3 items-stretch">
        <div className="relative min-w-0">
          <Pitch players={pitchPlayers} animate />
          {done && (
            <div className="absolute inset-0 grid place-items-center bg-black/75 backdrop-blur-sm rounded-xl">
              <div className="text-center">
                <div className="eyebrow mb-2">Матч завершён</div>
                <div className="score-num text-5xl mb-4">{snap.scoreHome} : {snap.scoreAway}</div>
                <button onClick={toReport} disabled={finalizing} className="btn btn-primary">{finalizing ? <><Loader size={16} className="animate-spin" /> Сохраняю…</> : 'К отчёту'}</button>
              </div>
            </div>
          )}
        </div>
        <div className="rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface)] flex flex-col min-h-[240px]">
          <div className="px-4 py-2.5 border-b border-[var(--border)] flex items-center justify-between shrink-0">
            <span className="eyebrow">Ход матча</span><span className="text-[11px] text-[var(--text-muted)] tabular">{clock}&apos;</span>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-1.5">
            {feed.length === 0 ? <p className="text-sm text-[var(--text-muted)] py-3 px-1">Идёт матч…</p> : feed.map((e, i) => {
              const m = EVENT_META[e.type] ?? { Icon: Target, color: 'var(--text-muted)' }; const Icon = m.Icon;
              return (
                <div key={i} className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] ${e.type === 'goal' ? 'border border-[var(--accent-border)]' : 'border border-[var(--border)]'}`} style={{ background: e.type === 'goal' ? 'var(--accent-soft)' : 'var(--surface-2)' }}>
                  <span className="w-9 text-right tabular text-[var(--text-muted)] shrink-0">{e.minute}{e.stoppage ? '+' + e.stoppage : ''}&apos;</span>
                  <Icon size={14} className="shrink-0" style={{ color: m.color }} fill={m.fill ? m.color : 'none'} />
                  <span className={e.type === 'goal' ? 'font-semibold' : ''}>{e.text.replace(/^\d+\+?\d*'\s*/, '')}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Панель замен (моя команда) */}
      {subOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 backdrop-blur-sm p-4" onClick={() => setSubOpen(false)}>
          <div className="w-full max-w-md rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--surface)] p-5 max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3"><h3 className="flex items-center gap-2"><ArrowLeftRight size={16} className="text-[var(--accent)]" /> Замена</h3><span className="eyebrow">{mine.subsUsed}/5</span></div>
            <div className="eyebrow mb-1.5">Основа — кого убрать</div>
            <div className="grid grid-cols-2 gap-1.5 mb-3">
              {mine.onField.map((p) => (
                <button key={p.id} onClick={() => setSelOut(selOut === p.id ? null : p.id)} className={`flex items-center gap-2 rounded-[var(--radius-sm)] border px-2.5 py-1.5 text-left text-sm ${selOut === p.id ? 'border-[var(--accent-border)]' : 'border-[var(--border)] hover:bg-[var(--surface-hover)]'}`} style={selOut === p.id ? { background: 'var(--accent-soft)' } : undefined}>
                  <span className="eyebrow text-[10px] w-8">{p.pos}</span><span className="flex-1 truncate">{surname(p.name)}</span>
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: fitColor(p.stamina) }} /><span className="tabular text-[11px]" style={{ color: fitColor(p.stamina) }}>{p.stamina}</span>
                </button>
              ))}
            </div>
            <div className="eyebrow mb-1.5">Запас — кого выпустить</div>
            <div className="grid grid-cols-2 gap-1.5 mb-4">
              {mine.bench.length === 0 ? <p className="text-xs text-[var(--text-muted)] col-span-2">Нет доступных.</p> : mine.bench.map((p) => (
                <button key={p.id} onClick={() => setSelIn(selIn === p.id ? null : p.id)} className={`flex items-center gap-2 rounded-[var(--radius-sm)] border px-2.5 py-1.5 text-left text-sm ${selIn === p.id ? 'border-[var(--accent-border)]' : 'border-[var(--border)] hover:bg-[var(--surface-hover)]'}`} style={selIn === p.id ? { background: 'var(--accent-soft)' } : undefined}>
                  <span className="eyebrow text-[10px] w-8">{p.pos}</span><span className="flex-1 truncate">{surname(p.name)}</span>
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: fitColor(p.stamina) }} /><span className="tabular text-[11px]" style={{ color: fitColor(p.stamina) }}>{p.stamina}</span>
                </button>
              ))}
            </div>
            {subErr && <div className="text-sm text-[var(--red)] mb-2">{subErr}</div>}
            <div className="flex gap-2">
              <button onClick={() => setSubOpen(false)} className="btn btn-secondary flex-1 justify-center">Закрыть</button>
              <button onClick={confirmSub} disabled={!selOut || !selIn || subPending || mine.subsUsed >= 5} className="btn btn-primary flex-1 justify-center">{subPending ? 'Замена…' : 'Подтвердить'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
