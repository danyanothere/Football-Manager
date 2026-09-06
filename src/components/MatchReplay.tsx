'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Pitch from './Pitch';

type RPlayer = { name: string; x: number; y: number; position: string };
type Team = { name: string; short: string; color: string; textColor: string; players: RPlayer[] };
type REvent = { minute: number; type: string; text: string; clubId: string | null };

export default function MatchReplay({
  home, away, homeClubId, events, finalHome, finalAway,
}: {
  home: Team; away: Team; homeClubId: string;
  events: REvent[]; finalHome: number; finalAway: number;
}) {
  const [minute, setMinute] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!playing) return;
    timer.current = setInterval(() => {
      setMinute((m) => {
        if (m >= 90) { setPlaying(false); return 90; }
        return m + 1;
      });
    }, 500 / speed);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [playing, speed]);

  const secondHalf = minute >= 45;

  // Счёт к текущей минуте
  const revealed = useMemo(() => events.filter((e) => e.minute <= minute), [events, minute]);
  const hs = revealed.filter((e) => e.type === 'goal' && e.clubId === homeClubId).length;
  const as = revealed.filter((e) => e.type === 'goal' && e.clubId && e.clubId !== homeClubId).length;

  // Куда команда атакует (x ворот соперника)
  const attackX = (isHome: boolean) => (isHome ? (secondHalf ? 0.06 : 0.94) : (secondHalf ? 0.94 : 0.06));

  // Позиции игроков на поле (со сменой сторон)
  const pitchPlayers = useMemo(() => {
    const mk = (t: Team, isHome: boolean) =>
      t.players.map((p, i) => {
        const dx = isHome ? (secondHalf ? 1 - p.x : p.x) : (secondHalf ? p.x : 1 - p.x);
        return {
          id: `${isHome ? 'h' : 'a'}${i}`,
          x: dx, y: p.y,
          label: (p.name[0] ?? '').toUpperCase(),
          name: p.name,
          color: t.color, textColor: t.textColor,
        };
      });
    return [...mk(home, true), ...mk(away, false)];
  }, [home, away, secondHalf]);

  // Позиция мяча по последнему событию около текущей минуты
  const ball = useMemo(() => {
    const recent = [...revealed].reverse().find((e) => minute - e.minute <= 2 &&
      ['goal', 'shot', 'save'].includes(e.type));
    if (recent) {
      const isHome = recent.clubId === homeClubId;
      return { x: attackX(isHome), y: 0.4 + (recent.minute % 3) * 0.1 };
    }
    // дрейф у центра
    return { x: 0.5 + Math.sin(minute) * 0.06, y: 0.5 + Math.cos(minute * 1.3) * 0.08 };
  }, [revealed, minute, homeClubId, secondHalf]);

  const key = events.filter((e) => ['goal', 'yellow_card', 'red_card', 'injury', 'substitution', 'halftime'].includes(e.type));
  const ICON: Record<string, string> = { goal: '⚽', yellow_card: '🟨', red_card: '🟥', injury: '🚑', substitution: '🔁', halftime: '⏸️' };

  function playPause() {
    if (minute >= 90) { setMinute(0); setPlaying(true); return; }
    setPlaying((p) => !p);
  }

  return (
    <div>
      {/* Табло */}
      <div className="grid grid-cols-3 items-center gap-2 bg-gradient-to-b from-[#12211a] to-[#0d160f] border border-white/10 rounded-xl p-4 mb-3">
        <div className="flex items-center gap-2 justify-start">
          <div className="w-9 h-9 rounded-lg grid place-items-center font-bold text-sm" style={{ background: home.color, color: home.textColor }}>{home.short}</div>
          <span className="text-sm font-semibold truncate">{home.name}</span>
        </div>
        <div className="text-center">
          <div className="text-3xl font-black tabular-nums">{hs} : {as}</div>
          <div className="text-[11px] text-emerald-400 tabular-nums">{minute}&apos; {secondHalf ? '· 2-й тайм' : '· 1-й тайм'}</div>
        </div>
        <div className="flex items-center gap-2 justify-end">
          <span className="text-sm font-semibold truncate text-right">{away.name}</span>
          <div className="w-9 h-9 rounded-lg grid place-items-center font-bold text-sm" style={{ background: away.color, color: away.textColor }}>{away.short}</div>
        </div>
      </div>

      {/* Поле */}
      <Pitch players={pitchPlayers} ball={ball} animate />

      {/* Управление */}
      <div className="flex items-center gap-2 mt-3">
        <button onClick={playPause}
          className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#07120b] font-semibold px-5 py-2 text-sm">
          {playing ? '⏸ Пауза' : minute >= 90 ? '↻ Заново' : '▶ Смотреть'}
        </button>
        <input type="range" min={0} max={90} value={minute}
          onChange={(e) => { setPlaying(false); setMinute(Number(e.target.value)); }}
          className="flex-1 accent-emerald-500" />
        <div className="flex gap-1">
          {[1, 2, 4].map((s) => (
            <button key={s} onClick={() => setSpeed(s)}
              className={`px-2 py-1 rounded text-xs font-semibold ${speed === s ? 'bg-emerald-500 text-[#07120b]' : 'bg-[#12211a] border border-white/10 text-[#8fb59d]'}`}>
              ×{s}
            </button>
          ))}
        </div>
      </div>
      <p className="text-[11px] text-[#8fb59d] mt-1 text-center">После перерыва команды меняются сторонами.</p>

      {/* Лента (подсветка текущего момента) */}
      <ol className="space-y-1.5 mt-4">
        {key.map((e, i) => {
          const passed = e.minute <= minute;
          return (
            <li key={i}
              className={`flex items-start gap-3 rounded-lg px-3 py-2 text-sm transition ${
                e.type === 'goal' && passed ? 'bg-emerald-500/10 border border-emerald-500/30' : 'bg-[#12211a] border border-white/5'
              } ${passed ? '' : 'opacity-40'}`}>
              <span className="w-6 text-right tabular-nums text-[#8fb59d]">{e.minute}&apos;</span>
              <span>{ICON[e.type] ?? '•'}</span>
              <span className={e.type === 'goal' ? 'font-semibold' : ''}>{e.text.replace(/^\d+'\s*/, '')}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
