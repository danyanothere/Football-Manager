import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ClubBadge } from '@/components/ui';
import PlayerAvatar from '@/components/PlayerAvatar';
import { reportAccess } from '@/lib/game/lifecycle';
import { Goal, Square, HeartPulse, ArrowLeftRight, Flag, CornerUpRight, ShieldAlert, Target, Star, Play, type LucideIcon } from 'lucide-react';

type ClubMeta = { id: string; name: string; short_name: string; primary_color: string; secondary_color: string };
type Ev = { minute: number; seq: number | null; type: string; club_id: string | null; player_id: string | null; detail: { text?: string; assist?: string; stoppage?: number } | null };
// Отображаемая минута с добавленным временем: 45+2', 90+4'.
const dispMin = (e: Ev) => e.detail?.stoppage ? `${e.minute}+${e.detail.stoppage}` : `${e.minute}`;
type RP = { name: string; position: string };
type Stats = Record<string, number>;

const EVENT_META: Record<string, { Icon: LucideIcon; color: string; fill?: boolean }> = {
  goal: { Icon: Goal, color: 'var(--accent)' }, yellow_card: { Icon: Square, color: '#f2b84b', fill: true },
  red_card: { Icon: Square, color: 'var(--red)', fill: true }, injury: { Icon: HeartPulse, color: 'var(--red)' },
  substitution: { Icon: ArrowLeftRight, color: 'var(--text-secondary)' }, offside: { Icon: Flag, color: 'var(--text-secondary)' },
  foul: { Icon: ShieldAlert, color: 'var(--text-muted)' }, corner: { Icon: CornerUpRight, color: 'var(--text-secondary)' },
};

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const { data: fx } = await supabase
    .from('fixtures')
    .select('id, round, kind, lifecycle, home_club_id, away_club_id, home_score, away_score, snapshot, created_at, home:home_club_id(id, name, short_name, primary_color, secondary_color), away:away_club_id(id, name, short_name, primary_color, secondary_color)')
    .eq('id', id).maybeSingle();
  if (!fx) redirect('/dashboard');

  const { data: myClub } = await supabase.from('clubs').select('id').eq('owner_id', user.id).maybeSingle();
  const isParticipant = !!myClub && (fx.home_club_id === myClub.id || fx.away_club_id === myClub.id);
  const published = fx.lifecycle === 'published';
  const admin = createAdminClient();

  // Источник результата: опубликованный снимок (всем) ИЛИ приватная симуляция
  // (участнику, который уже досмотрел/пропустил — результат неизменяем).
  type Snap = { stats?: { home: Stats; away: Stats }; lineups?: { home: { players: RP[] }; away: { players: RP[] } }; ratings?: Record<string, number> };
  let homeScore: number, awayScore: number, snap: Snap | null;
  if (published) {
    homeScore = fx.home_score; awayScore = fx.away_score;
    snap = fx.snapshot as Snap | null;
  } else {
    const { data: vs } = isParticipant ? await admin.from('match_view_states')
      .select('completed_at, skipped_at').eq('fixture_id', id).eq('user_id', user.id).maybeSingle() : { data: null };
    const viewed = !!(vs?.completed_at || vs?.skipped_at);
    const access = reportAccess(published, isParticipant, viewed);
    if (access === 'deny') redirect('/dashboard/match');
    if (access === 'gate') redirect(`/dashboard/match/${id}`);
    const { data: sim } = await admin.from('fixture_simulations')
      .select('home_score, away_score, stats, lineups, ratings').eq('fixture_id', id).maybeSingle();
    if (!sim) redirect(`/dashboard/match/${id}`);
    homeScore = sim.home_score; awayScore = sim.away_score;
    snap = { stats: sim.stats as Snap['stats'], lineups: sim.lineups as Snap['lineups'], ratings: sim.ratings as Snap['ratings'] };
  }

  const home = fx.home as unknown as ClubMeta, away = fx.away as unknown as ClubMeta;
  const meIsHome = myClub?.id === fx.home_club_id, meIsAway = myClub?.id === fx.away_club_id;
  const stats = snap?.stats; const ratings = snap?.ratings ?? {};

  const { data: eventsRaw } = await admin.from('match_events')
    .select('minute, seq, type, club_id, player_id, detail').eq('fixture_id', id)
    .order('minute', { ascending: true }).order('seq', { ascending: true, nullsFirst: true });
  const events = (eventsRaw ?? []) as Ev[];

  const motmEntry = Object.entries(ratings).sort((a, b) => b[1] - a[1])[0];
  const pids = [...new Set([...events.filter((e) => e.player_id).map((e) => e.player_id!), ...Object.keys(ratings)])];
  const { data: playersData } = pids.length
    ? await supabase.from('players').select('id, first_name, last_name, avatar_url, club_id').in('id', pids) : { data: [] };
  const byId = new Map((playersData ?? []).map((p) => [p.id, p]));
  const motm = motmEntry ? byId.get(motmEntry[0]) : null;

  const goals = events.filter((e) => e.type === 'goal');
  const feedTypes = ['goal', 'yellow_card', 'red_card', 'injury', 'substitution', 'offside', 'foul', 'corner'];
  const feed = events.filter((e) => feedTypes.includes(e.type));

  const statRows: [string, string][] = [
    ['Владение, %', 'possession'], ['Удары', 'shots'], ['В створ', 'onTarget'],
    ['Угловые', 'corners'], ['Офсайды', 'offsides'], ['Фолы', 'fouls'], ['Жёлтые', 'yellow'], ['Красные', 'red'],
  ];
  const topRatings = Object.entries(ratings).sort((a, b) => b[1] - a[1]); // все игроки с оценкой

  const H = 'text-lg font-bold mt-8 mb-3';

  return (
    <div className="app-content max-w-[880px]">
      <div className="mb-5"><Link href="/dashboard/match" className="text-sm text-[var(--text-muted)] hover:text-[var(--text-primary)]">← К матчам</Link></div>

      {/* Счёт */}
      <div className="rounded-[var(--radius-lg)] border border-[var(--border)] overflow-hidden mb-2"
        style={{ background: 'linear-gradient(160deg, var(--surface-2), var(--surface))' }}>
        <div className="px-6 py-3 border-b border-[var(--border)] flex items-center justify-between">
          <span className="eyebrow">{fx.kind === 'friendly' ? 'Товарищеский' : `Тур ${fx.round}`}</span>
          <span className="text-xs text-[var(--text-muted)]">{new Date(fx.created_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}</span>
        </div>
        <div className="px-8 py-8 grid grid-cols-[1fr_auto_1fr] items-center gap-6">
          <div className="flex flex-col items-center gap-1.5 text-center">
            <span className="eyebrow text-[10px]">Дома</span>
            <ClubBadge short={home.short_name} primary={home.primary_color} secondary={home.secondary_color} size={56} />
            <div className="font-semibold text-sm">{home.name}{meIsHome && <span className="ml-1.5 text-[10px] font-bold text-[var(--accent)]">ВЫ</span>}</div>
          </div>
          <div className="stat-num text-4xl tabular">{homeScore} : {awayScore}</div>
          <div className="flex flex-col items-center gap-1.5 text-center">
            <span className="eyebrow text-[10px]">Гости</span>
            <ClubBadge short={away.short_name} primary={away.primary_color} secondary={away.secondary_color} size={56} />
            <div className="font-semibold text-sm">{away.name}{meIsAway && <span className="ml-1.5 text-[10px] font-bold text-[var(--accent)]">ВЫ</span>}</div>
          </div>
        </div>
      </div>
      <div className="flex justify-center mb-4">
        <Link href={`/dashboard/match/${id}/live`} className="btn btn-secondary btn-sm"><Play size={15} /> Посмотреть повтор</Link>
      </div>

      {/* ОБЗОР */}
      <h2 className={H}>Обзор</h2>
      <div className="grid md:grid-cols-2 gap-5">
        <div className="rounded-[var(--radius-lg)] border border-[var(--border)] p-5">
          <div className="eyebrow mb-3">Голы</div>
          {goals.length === 0 ? <p className="text-sm text-[var(--text-muted)]">Голов не было.</p> : (
            <ul className="space-y-1.5 text-sm">
              {goals.map((g, i) => {
                const p = g.player_id ? byId.get(g.player_id) : null;
                const scorer = p ? `${p.first_name} ${p.last_name}` : 'Гол';
                const home_ = g.club_id === fx.home_club_id;
                return <li key={i} className="flex items-center gap-2"><span className="tabular text-[var(--text-muted)] w-10">{dispMin(g)}&apos;</span><Goal size={14} className="text-[var(--accent)]" /><span className={home_ ? '' : 'ml-auto flex-row-reverse text-right'}>{scorer}</span></li>;
              })}
            </ul>
          )}
        </div>
        {motm && motmEntry && (
          <div className="rounded-[var(--radius-lg)] border border-[var(--accent-border)] p-5" style={{ background: 'var(--accent-soft)' }}>
            <div className="eyebrow mb-3 flex items-center gap-2" style={{ color: 'var(--accent)' }}><Star size={14} /> Игрок матча</div>
            <div className="flex items-center gap-3">
              <PlayerAvatar player={motm} size="lg" />
              <div><div className="font-semibold text-lg">{motm.first_name} {motm.last_name}</div>
                <div className="stat-num text-2xl" style={{ color: 'var(--accent)' }}>{motmEntry[1].toFixed(1)}</div></div>
            </div>
          </div>
        )}
      </div>

      {/* СТАТИСТИКА */}
      {stats && (
        <>
          <h2 className={H}>Статистика</h2>
          <div className="rounded-[var(--radius-lg)] border border-[var(--border)] p-5 space-y-3">
            {statRows.map(([label, k]) => {
              const h = stats.home[k] ?? 0, a = stats.away[k] ?? 0; const total = h + a || 1;
              const isPoss = k === 'possession';
              return (
                <div key={k}>
                  <div className="flex justify-between text-sm mb-1"><span className="font-semibold tabular">{h}</span><span className="text-[var(--text-muted)] text-xs">{label}</span><span className="font-semibold tabular">{a}</span></div>
                  <div className="flex h-1.5 rounded-full overflow-hidden bg-white/10">
                    <div style={{ width: `${isPoss ? h : (h / total) * 100}%`, background: home.primary_color }} />
                    <div style={{ width: `${isPoss ? a : (a / total) * 100}%`, background: away.primary_color }} className="ml-auto" />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* СОБЫТИЯ */}
      <h2 className={H}>События</h2>
      {feed.length === 0 ? <p className="text-sm text-[var(--text-muted)]">Значимых событий не было.</p> : (
        <ol className="space-y-1.5">
          {feed.map((e, i) => {
            const m = EVENT_META[e.type] ?? { Icon: Target, color: 'var(--text-muted)' }; const Icon = m.Icon;
            return (
              <li key={i} className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${e.type === 'goal' ? 'border border-[var(--accent-border)]' : 'border border-[var(--border)]'}`}
                style={{ background: e.type === 'goal' ? 'var(--accent-soft)' : 'var(--surface)' }}>
                <span className="w-10 text-right tabular text-[var(--text-muted)] shrink-0">{dispMin(e)}&apos;</span>
                <Icon size={15} className="shrink-0" style={{ color: m.color }} fill={m.fill ? m.color : 'none'} />
                <span className={e.type === 'goal' ? 'font-semibold' : ''}>{(e.detail?.text ?? e.type).replace(/^\d+\+?\d*'\s*/, '')}</span>
              </li>
            );
          })}
        </ol>
      )}

      {/* СОСТАВЫ */}
      {snap?.lineups && (
        <>
          <h2 className={H}>Составы</h2>
          <div className="grid md:grid-cols-2 gap-5">
            {[{ t: home, xi: snap.lineups.home.players }, { t: away, xi: snap.lineups.away.players }].map(({ t, xi }, i) => (
              <div key={i} className="rounded-[var(--radius-lg)] border border-[var(--border)] p-5">
                <div className="flex items-center gap-2 mb-3"><ClubBadge short={t.short_name} primary={t.primary_color} secondary={t.secondary_color} size={24} /><span className="font-semibold text-sm">{t.name}</span></div>
                <ul className="space-y-1 text-sm">
                  {xi.map((p, j) => <li key={j} className="flex items-center gap-2"><span className="w-9 eyebrow">{p.position}</span><span>{p.name}</span></li>)}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}

      {/* ОЦЕНКИ */}
      {topRatings.length > 0 && (
        <>
          <h2 className={H}>Оценки игроков</h2>
          <div className="rounded-[var(--radius-lg)] border border-[var(--border)] p-5 space-y-2">
            {topRatings.map(([pid, r]) => {
              const p = byId.get(pid);
              return (
                <div key={pid} className="flex items-center gap-3 text-sm">
                  {p ? <PlayerAvatar player={p} size="sm" /> : null}
                  <span className="flex-1 truncate">{p ? `${p.first_name} ${p.last_name}` : '—'}</span>
                  <span className="stat-num tabular" style={{ color: r >= 7.5 ? 'var(--accent)' : 'var(--text-secondary)' }}>{r.toFixed(1)}</span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
