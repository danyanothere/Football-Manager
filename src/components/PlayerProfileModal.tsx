'use client';

import { overall, type Player } from '@/lib/game/types';

export type PlayerStats = {
  appearances: number;
  minutes: number;
  goals: number;
  assists: number;
  yellow_cards: number;
  red_cards: number;
  clean_sheets: number;
  rating_sum: number;
  rating_count: number;
};

const POS_LABEL: Record<string, string> = { GK: 'Вратарь', DEF: 'Защитник', MID: 'Полузащитник', FWD: 'Нападающий' };

function Bar({ label, value }: { label: string; value: number }) {
  const color = value >= 80 ? '#22c55e' : value >= 65 ? '#84cc16' : value >= 50 ? '#eab308' : '#ef4444';
  return (
    <div className="flex items-center gap-3">
      <span className="w-24 text-xs text-[#8fb59d]">{label}</span>
      <div className="flex-1 h-2 rounded-full bg-white/10 overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${value}%`, background: color }} />
      </div>
      <span className="w-7 text-right text-xs font-semibold tabular-nums">{value}</span>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string | number; accent?: boolean }) {
  return (
    <div className="rounded-lg bg-[#0d160f] border border-white/10 px-3 py-2 text-center">
      <div className={`text-lg font-bold tabular-nums ${accent ? 'text-emerald-400' : ''}`}>{value}</div>
      <div className="text-[10px] uppercase tracking-wide text-[#8fb59d] mt-0.5">{label}</div>
    </div>
  );
}

export default function PlayerProfileModal({
  player,
  stats,
  onClose,
}: {
  player: Player;
  stats: PlayerStats | null;
  onClose: () => void;
}) {
  const s = stats ?? {
    appearances: 0, minutes: 0, goals: 0, assists: 0,
    yellow_cards: 0, red_cards: 0, clean_sheets: 0, rating_sum: 0, rating_count: 0,
  };
  const avg = s.rating_count > 0 ? (s.rating_sum / s.rating_count).toFixed(2) : '—';
  const isKeeper = player.position === 'GK';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#12211a] border border-white/10 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Шапка */}
        <div className="flex items-center gap-4 p-5 bg-gradient-to-b from-[#16241b] to-[#12211a] border-b border-white/10">
          <div className="w-16 h-16 rounded-xl grid place-items-center bg-emerald-500/15 border border-emerald-500/30">
            <span className="text-2xl font-bold text-emerald-400 tabular-nums">{overall(player)}</span>
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-xl font-bold truncate">{player.first_name} {player.last_name}</h2>
            <p className="text-sm text-[#8fb59d]">
              {POS_LABEL[player.position]} · {player.age} лет · €{Number(player.market_value).toLocaleString('ru-RU')}
            </p>
          </div>
          <button onClick={onClose} className="text-[#8fb59d] hover:text-white text-xl leading-none">✕</button>
        </div>

        <div className="p-5 space-y-5">
          {/* Статистика */}
          <section>
            <h3 className="text-xs uppercase tracking-wider text-[#8fb59d] mb-2">Статистика</h3>
            <div className="grid grid-cols-4 gap-2">
              <Stat label="Матчи" value={s.appearances} />
              <Stat label="Минуты" value={s.minutes} />
              <Stat label="Голы" value={s.goals} accent />
              <Stat label="Пасы" value={s.assists} accent />
              <Stat label="Ср. оценка" value={avg} accent />
              <Stat label="Жёлтые" value={s.yellow_cards} />
              <Stat label="Красные" value={s.red_cards} />
              {isKeeper
                ? <Stat label="Сухие" value={s.clean_sheets} />
                : <Stat label="Сухие" value={s.clean_sheets} />}
            </div>
          </section>

          {/* Характеристики */}
          <section>
            <h3 className="text-xs uppercase tracking-wider text-[#8fb59d] mb-2">Характеристики</h3>
            <div className="space-y-2">
              {isKeeper && <Bar label="Вратарь" value={player.goalkeeping} />}
              <Bar label="Скорость" value={player.pace} />
              <Bar label="Удар" value={player.shooting} />
              <Bar label="Пас" value={player.passing} />
              <Bar label="Дриблинг" value={player.dribbling} />
              <Bar label="Отбор" value={player.defending} />
              <Bar label="Физика" value={player.physical} />
            </div>
          </section>

          {/* Состояние */}
          <section className="flex gap-4 text-xs">
            <div className="flex-1">
              <div className="flex justify-between mb-1"><span className="text-[#8fb59d]">Форма</span><span>{player.stamina}%</span></div>
              <div className="h-1.5 rounded-full bg-white/10"><div className="h-full rounded-full bg-sky-500" style={{ width: `${player.stamina}%` }} /></div>
            </div>
            <div className="flex-1">
              <div className="flex justify-between mb-1"><span className="text-[#8fb59d]">Мораль</span><span>{player.morale}%</span></div>
              <div className="h-1.5 rounded-full bg-white/10"><div className="h-full rounded-full bg-fuchsia-500" style={{ width: `${player.morale}%` }} /></div>
            </div>
            {player.is_injured && (
              <span className="self-center rounded bg-red-500/20 text-red-300 px-2 py-1">Травма</span>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
