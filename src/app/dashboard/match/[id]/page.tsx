import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import type { TeamMatchStats } from '@/lib/game/engine';
import MatchReplay from '@/components/MatchReplay';

const EVENT_ICON: Record<string, string> = {
  kickoff: '🟢', goal: '⚽', save: '🧤', yellow_card: '🟨', red_card: '🟥',
  injury: '🚑', substitution: '🔁', halftime: '⏸️', fulltime: '🏁', shot: '👟', chance: '⚡',
};

export default async function MatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: fixture } = await supabase
    .from('fixtures')
    .select('*, home:home_club_id(name, short_name, primary_color, secondary_color), away:away_club_id(name, short_name, primary_color, secondary_color)')
    .eq('id', id)
    .maybeSingle();
  if (!fixture) redirect('/dashboard');

  const { data: events } = await supabase
    .from('match_events')
    .select('*')
    .eq('fixture_id', id)
    .order('minute', { ascending: true })
    .order('created_at', { ascending: true });

  const home = fixture.home as unknown as { name: string; short_name: string; primary_color: string; secondary_color: string };
  const away = fixture.away as unknown as { name: string; short_name: string; primary_color: string; secondary_color: string };

  // Данные для повтора матча (если есть снимок расстановок)
  type RP = { name: string; x: number; y: number; position: string };
  const lineups = (fixture.snapshot as { lineups?: { home: { players: RP[] }; away: { players: RP[] } } } | null)?.lineups;
  const replayEvents = (events ?? []).map((e) => ({
    minute: e.minute, type: e.type, clubId: e.club_id as string | null,
    text: (e.detail as { text?: string } | null)?.text ?? `${e.minute}' ${e.type}`,
  }));

  // Показываем значимые события (без каждого удара)
  const key = (events ?? []).filter((e) =>
    ['kickoff', 'goal', 'yellow_card', 'red_card', 'injury', 'substitution', 'halftime', 'fulltime'].includes(e.type)
  );

  return (
    <main className="min-h-screen bg-[#0a110c] text-[#e7f0ea]">
      <header className="border-b border-white/10 bg-[#0d160f]">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between">
          <Link href="/dashboard" className="text-sm text-[#8fb59d] hover:text-white">← В кабинет</Link>
          <span className="text-xs uppercase tracking-wider text-[#8fb59d]">Матч завершён</span>
        </div>
      </header>

      <div className="max-w-2xl mx-auto px-4 py-6">
        {/* Повтор матча с анимацией (если есть снимок) */}
        {lineups ? (
          <div className="mb-6">
            <MatchReplay
              homeClubId={fixture.home_club_id}
              home={{ name: home.name, short: home.short_name, color: home.primary_color, textColor: home.secondary_color, players: lineups.home.players }}
              away={{ name: away.name, short: away.short_name, color: away.primary_color, textColor: away.secondary_color, players: lineups.away.players }}
              events={replayEvents}
              finalHome={fixture.home_score}
              finalAway={fixture.away_score}
            />
          </div>
        ) : (
          <div className="grid grid-cols-3 items-center gap-4 bg-gradient-to-b from-[#12211a] to-[#0d160f] border border-white/10 rounded-2xl p-6 mb-6">
            <div className="flex flex-col items-center gap-2">
              <div className="w-14 h-14 rounded-xl grid place-items-center font-bold text-lg" style={{ background: home.primary_color, color: home.secondary_color }}>{home.short_name}</div>
              <span className="text-sm font-semibold text-center">{home.name}</span>
            </div>
            <div className="text-center">
              <div className="text-4xl font-black tabular-nums tracking-wider">{fixture.home_score} : {fixture.away_score}</div>
              <div className="text-[11px] text-[#8fb59d] mt-1 uppercase">финал</div>
            </div>
            <div className="flex flex-col items-center gap-2">
              <div className="w-14 h-14 rounded-xl grid place-items-center font-bold text-lg" style={{ background: away.primary_color, color: away.secondary_color }}>{away.short_name}</div>
              <span className="text-sm font-semibold text-center">{away.name}</span>
            </div>
          </div>
        )}

        {/* Статистика матча */}
        {(() => {
          const s = (fixture.snapshot as { stats?: { home: TeamMatchStats; away: TeamMatchStats } } | null)?.stats;
          if (!s) return null;
          const rows: [string, number, number, boolean?][] = [
            ['Владение, %', s.home.possession, s.away.possession, true],
            ['Удары', s.home.shots, s.away.shots],
            ['В створ', s.home.onTarget, s.away.onTarget],
            ['Угловые', s.home.corners, s.away.corners],
            ['Фолы', s.home.fouls, s.away.fouls],
            ['Жёлтые', s.home.yellow, s.away.yellow],
            ['Красные', s.home.red, s.away.red],
          ];
          return (
            <div className="mb-6">
              <h2 className="text-xs uppercase tracking-wider text-[#8fb59d] mb-3">Статистика матча</h2>
              <div className="bg-[#12211a] border border-white/10 rounded-xl p-4 space-y-3">
                {rows.map(([label, h, a, bar]) => {
                  const total = h + a || 1;
                  const hp = Math.round((h / total) * 100);
                  return (
                    <div key={label}>
                      <div className="flex justify-between text-sm mb-1">
                        <span className="font-semibold tabular-nums">{h}</span>
                        <span className="text-[#8fb59d] text-xs">{label}</span>
                        <span className="font-semibold tabular-nums">{a}</span>
                      </div>
                      <div className="flex h-1.5 rounded-full overflow-hidden bg-white/10">
                        <div style={{ width: `${bar ? h : hp}%`, background: home.primary_color }} />
                        <div style={{ width: `${bar ? a : 100 - hp}%`, background: away.primary_color }} className="ml-auto" />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* Лента событий (для матчей без снимка расстановок) */}
        {!lineups && <>
        <h2 className="text-xs uppercase tracking-wider text-[#8fb59d] mb-3">Ход матча</h2>
        <ol className="space-y-1.5">
          {key.map((e) => {
            const text = (e.detail as { text?: string } | null)?.text ?? `${e.minute}' ${e.type}`;
            const isGoal = e.type === 'goal';
            return (
              <li key={e.id}
                className={`flex items-start gap-3 rounded-lg px-3 py-2 text-sm ${
                  isGoal ? 'bg-emerald-500/10 border border-emerald-500/30' : 'bg-[#12211a] border border-white/5'
                }`}>
                <span className="w-6 text-right tabular-nums text-[#8fb59d]">{e.minute}&apos;</span>
                <span>{EVENT_ICON[e.type] ?? '•'}</span>
                <span className={isGoal ? 'font-semibold' : ''}>{text.replace(/^\d+'\s*/, '')}</span>
              </li>
            );
          })}
        </ol>
        </>}

        <div className="mt-6 flex gap-3">
          <Link href="/dashboard" className="flex-1 text-center rounded-lg bg-[#12211a] border border-white/10 py-2.5 text-sm hover:border-emerald-500/40">Состав</Link>
          <Link href="/dashboard/match" className="flex-1 text-center rounded-lg bg-emerald-500 text-[#07120b] font-semibold py-2.5 text-sm hover:bg-emerald-400">Сыграть ещё</Link>
        </div>
      </div>
    </main>
  );
}
