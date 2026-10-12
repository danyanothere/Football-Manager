'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Play, Pause, ArrowLeftRight, Goal, Square, HeartPulse, Flag, CornerUpRight, ShieldAlert, Clock, Target, Loader, type LucideIcon } from 'lucide-react';
import MatchField, { type RevealState } from './MatchField';
import { ClubBadge } from './ui';
import { createClient } from '@/lib/supabase/client';

// Стабильный seed из fixtureId (детерминированная визуальная анимация)
const seedFrom = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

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

export default function LiveMatch({
  fixtureId, homeClubId, mySide, hvh, home, away, initial, commandAction, finalizeAction, controlAction,
}: {
  fixtureId: string; homeClubId: string; mySide: 'home' | 'away'; hvh: boolean; home: TeamMeta; away: TeamMeta; initial: Snapshot;
  commandAction: (fixtureId: string, outId: string, inId: string) => Promise<{ ok: boolean; error?: string }>;
  finalizeAction: (fixtureId: string) => Promise<{ ok: boolean }>;
  controlAction: (fixtureId: string, rate?: number, paused?: boolean) => Promise<{ ok: boolean }>;
}) {
  const router = useRouter();
  const [snap, setSnap] = useState<Snapshot>(initial);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [finalizing, setFinalizing] = useState(false);
  const [reveal, setReveal] = useState<RevealState | null>(null);
  const [subOpen, setSubOpen] = useState(false);
  const [selOut, setSelOut] = useState<string | null>(null);
  const [selIn, setSelIn] = useState<string | null>(null);
  const [subErr, setSubErr] = useState<string | null>(null);
  const [subPending, setSubPending] = useState(false);

  const busy = useRef(false);
  const done = snap.period === 'FULL' || snap.status === 'COMPLETED';

  // Опрос через Route Handler (fetch), а не Server Action: Server Actions
  // выполняются по очереди, и опрос задерживал бы замены и паузу.
  // На скрытой вкладке не опрашиваем — матч идёт по серверному времени и догонится.
  const pump = async (force = false) => {
    if (busy.current) return;
    if (!force && typeof document !== 'undefined' && document.hidden) return;
    busy.current = true;
    try {
      const res = await fetch(`/api/match/${fixtureId}/live`, { method: 'POST', cache: 'no-store' });
      if (res.ok) { const s = (await res.json()) as Snapshot | null; if (s) setSnap(s); }
    } catch { /* сеть моргнула — следующий тик повторит */ }
    finally { busy.current = false; }
  };

  // Часы: раз в 800мс просим сервер продвинуть матч ПО СЕРВЕРНОМУ ВРЕМЕНИ.
  // Число клиентов/вкладок не влияет на скорость — сервер считает от elapsed.
  useEffect(() => {
    if (done) return;
    const t = setInterval(() => { void pump(); }, 800);
    const first = setTimeout(() => { void pump(true); }, 0);
    const onVisible = () => { if (!document.hidden) void pump(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(t); clearTimeout(first); document.removeEventListener('visibilitychange', onVisible); };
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

  // Отображаемый счёт/лента идут от ВИЗУАЛЬНОГО раскрытия (гол виден только
  // после того как мяч визуально дошёл до ворот). После FULL — authoritative.
  const dispHome = done ? snap.scoreHome : reveal?.hs ?? 0;
  const dispAway = done ? snap.scoreAway : reveal?.as ?? 0;
  const seed = seedFrom(fixtureId);
  const secondHalf = snap.period === 'SECOND' || snap.period === 'FULL';
  const targetMinute = snap.inStoppage ? (snap.period === 'FIRST' ? 45 : 90) + snap.stoppageMin : snap.minute;

  const clock = snap.inStoppage ? `${snap.period === 'FIRST' ? 45 : 90}+${snap.stoppageMin}` : `${snap.minute}`;
  const phaseLabel = snap.period === 'FIRST' ? '1-й тайм' : snap.period === 'SECOND' ? '2-й тайм' : 'Матч завершён';
  const mine = snap[mySide];
  const toFP = (arr: PanelP[]) => arr.map((p) => ({ id: p.id, name: p.name, pos: p.pos, stamina: p.stamina }));
  const feed = (done ? snap.events : reveal?.revealed ?? []).filter((e) => FEED.includes(e.type));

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
          <div className="score-num text-2xl leading-none">{dispHome} : {dispAway}</div>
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
          <MatchField
            home={toFP(snap.home.onField)} away={toFP(snap.away.onField)}
            homeClubId={homeClubId}
            homeColor={home.color} homeTextColor={home.textColor} awayColor={away.color} awayTextColor={away.textColor}
            events={snap.events} targetMinute={targetMinute} secondHalf={secondHalf} seed={seed}
            paused={!playing && !hvh} finished={done} speed={speed}
            onReveal={setReveal} />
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
