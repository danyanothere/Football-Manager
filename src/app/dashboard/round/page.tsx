import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { PageHeader, ClubBadge } from '@/components/ui';
import { Trophy, AlertTriangle, ArrowRightLeft, Goal, ShieldAlert, Wallet, ChevronRight, Star } from 'lucide-react';
import PlayerAvatar from '@/components/PlayerAvatar';

const Crest = ClubBadge;
type ClubMeta = { id?: string; name: string; short_name: string; primary_color: string; secondary_color: string };
type Ev = { minute: number; type: string; club_id: string | null; player_id: string | null; detail: { text?: string; assist?: string } | null };

const money = (n: number) => `${n < 0 ? '−' : '+'}€${Math.abs(n).toLocaleString('ru-RU')}`;

export default async function RoundPage() {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  // Волна A: клуб и текущий сезон независимы.
  const [{ data: club }, { data: season }] = await Promise.all([
    supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle(),
    supabase.from('seasons').select('id, number').eq('is_current', true).maybeSingle(),
  ]);
  if (!club) redirect('/dashboard');
  if (!season) redirect('/dashboard/match');
  const myFx = `home_club_id.eq.${club.id},away_club_id.eq.${club.id}`;

  // Волна B: мой последний матч, таблица, следующий соперник, финансы — параллельно.
  const [{ data: mine }, { data: tableRows }, { data: nextUp }, { data: tx }] = await Promise.all([
    // Последний сыгранный матч пользователя → определяем тур
    supabase.from('fixtures')
      .select('id, round, home_club_id, away_club_id, home_score, away_score, snapshot')
      .eq('season_id', season.id).eq('status', 'finished').or(myFx)
      .order('round', { ascending: false }).order('created_at', { ascending: false }).limit(1),
    supabase.from('season_clubs')
      .select('*, clubs(name, short_name, primary_color, secondary_color)').eq('season_id', season.id),
    supabase.from('fixtures')
      .select('round, home:home_club_id(id, name, short_name, primary_color, secondary_color), away:away_club_id(id, name, short_name, primary_color, secondary_color)')
      .eq('season_id', season.id).eq('status', 'scheduled').or(myFx)
      .order('round', { ascending: true }).order('scheduled_at', { ascending: true }).limit(1),
    // Финансы за этот матч
    supabase.from('transactions')
      .select('type, amount, description, created_at').eq('club_id', club.id)
      .in('type', ['MATCH_REWARD', 'MATCH_INCOME', 'WAGES'])
      .order('created_at', { ascending: false }).limit(3),
  ]);

  const userFx = mine?.[0];
  if (!userFx) redirect('/dashboard/match');
  const round = userFx.round;
  const isHome = userFx.home_club_id === club.id;
  const myScore = isHome ? userFx.home_score : userFx.away_score;
  const oppScore = isHome ? userFx.away_score : userFx.home_score;
  const outcome = myScore > oppScore ? 'win' : myScore === oppScore ? 'draw' : 'loss';

  // Все матчи тура
  const fxSel = 'id, home_club_id, away_club_id, home_score, away_score, home:home_club_id(id, name, short_name, primary_color, secondary_color), away:away_club_id(id, name, short_name, primary_color, secondary_color)';
  // Волна C: матчи тура, события моего матча и тактики сторон — параллельно.
  const [{ data: roundFx }, { data: eventsRaw }, { data: myTac }, { data: oppTac }] = await Promise.all([
    supabase.from('fixtures').select(fxSel).eq('season_id', season.id).eq('round', round).eq('status', 'finished'),
    // События матча пользователя
    supabase.from('match_events').select('minute, type, club_id, player_id, detail').eq('fixture_id', userFx.id).order('minute', { ascending: true }),
    supabase.from('tactics').select('defensive_line, style').eq('club_id', club.id).maybeSingle(),
    supabase.from('tactics').select('style').eq('club_id', isHome ? userFx.away_club_id : userFx.home_club_id).maybeSingle(),
  ]);
  const events = (eventsRaw ?? []) as Ev[];

  // Игрок матча — по сохранённым рейтингам
  const ratings = ((userFx.snapshot as { ratings?: Record<string, number> } | null)?.ratings ?? {}) as Record<string, number>;
  const motmEntry = Object.entries(ratings).sort((a, b) => b[1] - a[1])[0];
  const motmId = motmEntry?.[0];

  // Имена/аватары игроков событий + MOTM
  const pids = [...new Set([...events.filter((e) => e.player_id).map((e) => e.player_id!), ...(motmId ? [motmId] : [])])];
  const { data: playersData } = pids.length
    ? await supabase.from('players').select('id, first_name, last_name, avatar_url').in('id', pids)
    : { data: [] };
  const byId = new Map((playersData ?? []).map((p) => [p.id, p]));
  const nameById = new Map((playersData ?? []).map((p) => [p.id, `${p.first_name} ${p.last_name}`.trim()]));
  const lastName = (id: string | null) => (id && nameById.get(id)?.split(' ').slice(-1)[0]) || '—';
  const motm = motmId ? byId.get(motmId) : null;

  // Разбор по типам (моя команда)
  const goals = events.filter((e) => e.type === 'goal');
  const myCards = events.filter((e) => (e.type === 'yellow_card' || e.type === 'red_card') && e.club_id === club.id);
  const myReds = myCards.filter((e) => e.type === 'red_card');
  const myInjuries = events.filter((e) => e.type === 'injury' && e.club_id === club.id);
  const mySubs = events.filter((e) => e.type === 'substitution' && e.club_id === club.id);

  // Лучшие игроки: голы+пасы моей команды
  const perf = new Map<string, { g: number; a: number }>();
  for (const g of goals) {
    if (g.club_id !== club.id) continue;
    if (g.player_id) { const r = perf.get(g.player_id) ?? { g: 0, a: 0 }; r.g++; perf.set(g.player_id, r); }
    const aid = g.detail?.assist;
    if (aid) { const r = perf.get(aid) ?? { g: 0, a: 0 }; r.a++; perf.set(aid, r); }
  }
  const topPerformers = [...perf.entries()]
    .sort((x, y) => (y[1].g * 2 + y[1].a) - (x[1].g * 2 + x[1].a)).slice(0, 3);

  // Тактические причины результата
  const reasons: string[] = [];
  if (isHome && outcome !== 'loss') reasons.push('Домашнее преимущество добавило команде уверенности.');
  if ((myTac?.defensive_line ?? 50) > 70 && oppTac?.style === 'quick_attack' && oppScore >= 2)
    reasons.push('Высокая линия обороны против быстрых атак соперника обернулась контратаками.');
  if (myReds.length) reasons.push(`Удаление (${myReds.map((e) => lastName(e.player_id)).join(', ')}) осложнило игру в меньшинстве.`);
  if (myInjuries.length) reasons.push('Травмы по ходу матча вынудили перестраивать состав.');
  if (topPerformers.length && topPerformers[0][1].g >= 2) reasons.push(`${lastName(topPerformers[0][0])} оформил(а) дубль и решил(а) исход.`);
  if (!reasons.length) reasons.push(outcome === 'win' ? 'Класс и реализация моментов принесли победу.' : outcome === 'draw' ? 'Равная игра — соперники поделили очки.' : 'Соперник действовал точнее в ключевые моменты.');

  // Таблица
  const table = [...(tableRows ?? [])].sort((a, b) => b.points - a.points || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
  const myPos = table.findIndex((r) => r.club_id === club.id) + 1;

  // Следующий соперник
  const nx = nextUp?.[0];
  const nxHome = nx ? (nx.home as unknown as ClubMeta).id === club.id : false;
  const nextOpp = nx ? (nxHome ? nx.away : nx.home) as unknown as ClubMeta : null;

  // Финансы за этот матч
  const finRows = (tx ?? []);
  const finNet = finRows.reduce((s, t) => s + Number(t.amount), 0);

  const oppMeta = (isHome
    ? (roundFx?.find((f) => f.id === userFx.id)?.away)
    : (roundFx?.find((f) => f.id === userFx.id)?.home)) as unknown as ClubMeta | undefined;

  const outColor = outcome === 'win' ? 'var(--accent)' : outcome === 'loss' ? 'var(--red)' : 'var(--text-secondary)';
  const outLabel = outcome === 'win' ? 'Победа' : outcome === 'loss' ? 'Поражение' : 'Ничья';

  return (
    <div className="app-content max-w-[1000px]">
      <PageHeader title={`Итоги тура ${round}`} subtitle={`Сезон ${season.number}`} />

      {/* Результат пользователя */}
      <div className="rounded-[var(--radius-lg)] border border-[var(--border)] overflow-hidden mb-8"
        style={{ background: 'linear-gradient(160deg, var(--surface-2), var(--surface))' }}>
        <div className="px-6 py-3 border-b border-[var(--border)] flex items-center justify-between">
          <span className="eyebrow" style={{ color: outColor }}>{outLabel}</span>
          <Link href={`/dashboard/match/${userFx.id}`} className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center gap-1">Смотреть матч <ChevronRight size={13} /></Link>
        </div>
        <div className="px-8 py-8 grid grid-cols-[1fr_auto_1fr] items-center gap-6">
          <div className="flex flex-col items-center gap-3 text-center">
            <Crest short={club.short_name} primary={club.primary_color} secondary={club.secondary_color} size={56} />
            <div className="font-semibold">{club.name}</div>
          </div>
          <div className="stat-num text-4xl tabular">{myScore} : {oppScore}</div>
          <div className="flex flex-col items-center gap-3 text-center">
            {oppMeta && <Crest short={oppMeta.short_name} primary={oppMeta.primary_color} secondary={oppMeta.secondary_color} size={56} />}
            <div className="font-semibold">{oppMeta?.name ?? 'Соперник'}</div>
          </div>
        </div>
      </div>

      {/* Отчёт о матче */}
      <div className="grid md:grid-cols-2 gap-5 mb-8">
        {/* Хронология */}
        <div className="rounded-[var(--radius-lg)] border border-[var(--border)] p-5">
          <h3 className="mb-3 flex items-center gap-2"><Goal size={16} className="text-[var(--accent)]" /> Ключевые события</h3>
          {events.filter((e) => ['goal', 'red_card', 'yellow_card', 'injury', 'substitution'].includes(e.type)).length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">Без голевых событий.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {events.filter((e) => ['goal', 'red_card', 'yellow_card', 'injury', 'substitution'].includes(e.type)).map((e, i) => (
                <li key={i} className="flex gap-2 text-[var(--text-secondary)]">
                  <span className="tabular text-[var(--text-muted)] w-9 shrink-0">{e.minute}&apos;</span>
                  <span>{e.detail?.text ?? e.type}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Показатели + причины */}
        <div className="space-y-5">
          {motm && motmEntry && (
            <div className="rounded-[var(--radius-lg)] border border-[var(--accent-border)] p-5" style={{ background: 'var(--accent-soft)' }}>
              <div className="eyebrow mb-3 flex items-center gap-2" style={{ color: 'var(--accent)' }}><Star size={14} /> Игрок матча</div>
              <div className="flex items-center gap-3">
                <PlayerAvatar player={motm} size="lg" />
                <div>
                  <div className="font-semibold text-lg">{motm.first_name} {motm.last_name}</div>
                  <div className="stat-num text-2xl" style={{ color: 'var(--accent)' }}>{motmEntry[1].toFixed(1)}</div>
                </div>
              </div>
            </div>
          )}

          <div className="rounded-[var(--radius-lg)] border border-[var(--border)] p-5">
            <h3 className="mb-3 flex items-center gap-2"><Trophy size={16} className="text-[var(--accent)]" /> Лучшие игроки</h3>
            {topPerformers.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">Голов не забито.</p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {topPerformers.map(([id, s]) => (
                  <li key={id} className="flex justify-between">
                    <span className="font-medium">{nameById.get(id) ?? '—'}</span>
                    <span className="text-[var(--text-muted)] tabular">{s.g ? `${s.g} гол` : ''}{s.g && s.a ? ', ' : ''}{s.a ? `${s.a} пас` : ''}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 pt-3 border-t border-[var(--border)] flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
              {myCards.length > 0 && <span className="inline-flex items-center gap-1"><ShieldAlert size={12} /> Карточки: {myCards.length}{myReds.length ? ` (🟥 ${myReds.length})` : ''}</span>}
              {myInjuries.length > 0 && <span className="inline-flex items-center gap-1"><AlertTriangle size={12} /> Травмы: {myInjuries.map((e) => lastName(e.player_id)).join(', ')}</span>}
              {mySubs.length > 0 && <span className="inline-flex items-center gap-1"><ArrowRightLeft size={12} /> Замены: {mySubs.length}</span>}
            </div>
          </div>

          <div className="rounded-[var(--radius-lg)] border border-[var(--border)] p-5">
            <h3 className="mb-3">Почему так сыграли</h3>
            <ul className="space-y-1.5 text-sm text-[var(--text-secondary)]">
              {reasons.map((r, i) => <li key={i} className="flex gap-2"><span className="text-[var(--accent)]">•</span>{r}</li>)}
            </ul>
          </div>
        </div>
      </div>

      {/* Финансы */}
      <div className="rounded-[var(--radius-lg)] border border-[var(--border)] p-5 mb-8">
        <h3 className="mb-3 flex items-center gap-2"><Wallet size={16} className="text-[var(--accent)]" /> Финансы за матч</h3>
        <div className="space-y-1.5 text-sm">
          {finRows.length === 0 ? <p className="text-[var(--text-muted)]">Нет операций.</p> : finRows.map((t, i) => (
            <div key={i} className="flex justify-between">
              <span className="text-[var(--text-secondary)]">{t.description}</span>
              <span className="tabular" style={{ color: Number(t.amount) < 0 ? 'var(--red)' : 'var(--accent)' }}>{money(Number(t.amount))}</span>
            </div>
          ))}
          {finRows.length > 0 && (
            <div className="flex justify-between pt-2 mt-2 border-t border-[var(--border)] font-semibold">
              <span>Итог</span>
              <span className="tabular" style={{ color: finNet < 0 ? 'var(--red)' : 'var(--accent)' }}>{money(finNet)}</span>
            </div>
          )}
          <div className="flex justify-between pt-2 mt-1 text-[var(--text-muted)]">
            <span>Баланс клуба</span>
            <span className="tabular">€{Number(club.budget ?? 0).toLocaleString('ru-RU')}</span>
          </div>
        </div>
      </div>

      {/* Остальные матчи тура */}
      <h3 className="mb-2">Остальные матчи тура</h3>
      <div className="divide-y divide-[var(--border)] mb-8">
        {(roundFx ?? []).filter((f) => f.id !== userFx.id).map((f) => {
          const h = f.home as unknown as ClubMeta, a = f.away as unknown as ClubMeta;
          return (
            <div key={f.id} className="flex items-center gap-4 py-3 px-2">
              <div className="flex items-center gap-2.5 flex-1 justify-end min-w-0">
                <span className="font-medium truncate text-right">{h.name}</span>
                <Crest short={h.short_name} primary={h.primary_color} secondary={h.secondary_color} size={26} />
              </div>
              <div className="stat-num tabular px-3 min-w-[64px] text-center">{f.home_score} : {f.away_score}</div>
              <div className="flex items-center gap-2.5 flex-1 min-w-0">
                <Crest short={a.short_name} primary={a.primary_color} secondary={a.secondary_color} size={26} />
                <span className="font-medium truncate">{a.name}</span>
              </div>
            </div>
          );
        })}
        {(roundFx ?? []).filter((f) => f.id !== userFx.id).length === 0 && (
          <p className="text-sm text-[var(--text-muted)] py-3 px-2">Других матчей в этом туре не было.</p>
        )}
      </div>

      {/* Таблица (компактно) + следующий соперник */}
      <div className="grid md:grid-cols-[1.4fr_1fr] gap-5">
        <div className="rounded-[var(--radius-lg)] border border-[var(--border)] p-5">
          <div className="flex items-center justify-between mb-3">
            <h3>Турнирная таблица</h3>
            <Link href="/dashboard/table" className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]">Вся таблица →</Link>
          </div>
          <div className="space-y-1">
            {table.slice(0, 6).map((r, i) => {
              const c = r.clubs as unknown as ClubMeta; const mineRow = r.club_id === club.id;
              return (
                <div key={r.club_id} className="flex items-center gap-3 text-sm py-1.5 px-2 rounded-md"
                  style={mineRow ? { background: 'var(--accent-soft)' } : undefined}>
                  <span className="w-5 text-center text-[var(--text-muted)] tabular">{i + 1}</span>
                  <Crest short={c.short_name} primary={c.primary_color} secondary={c.secondary_color} size={22} />
                  <span className="flex-1 truncate font-medium">{c.name}</span>
                  <span className="text-[var(--text-muted)] tabular text-xs">{r.played} и</span>
                  <span className="stat-num tabular w-6 text-right">{r.points}</span>
                </div>
              );
            })}
            {myPos > 6 && (
              <div className="flex items-center gap-3 text-sm py-1.5 px-2 rounded-md mt-1" style={{ background: 'var(--accent-soft)' }}>
                <span className="w-5 text-center text-[var(--text-muted)] tabular">{myPos}</span>
                <Crest short={club.short_name} primary={club.primary_color} secondary={club.secondary_color} size={22} />
                <span className="flex-1 truncate font-medium">{club.name}</span>
                <span className="stat-num tabular w-6 text-right">{table[myPos - 1]?.points ?? 0}</span>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-[var(--radius-lg)] border border-[var(--border)] p-5 flex flex-col">
          <h3 className="mb-3">Следующий матч</h3>
          {nextOpp ? (
            <>
              <div className="flex items-center gap-3 mb-1">
                <Crest short={nextOpp.short_name} primary={nextOpp.primary_color} secondary={nextOpp.secondary_color} size={40} />
                <div>
                  <div className="font-semibold">{nextOpp.name}</div>
                  <div className="text-xs text-[var(--text-muted)]">Тур {nx!.round} · {nxHome ? 'дома' : 'в гостях'}</div>
                </div>
              </div>
              <Link href="/dashboard/match" className="btn btn-primary mt-auto w-full justify-center">К матч-центру</Link>
            </>
          ) : (
            <>
              <p className="text-sm text-[var(--text-muted)]">Сезон завершён. Запусти новый в Матч-центре.</p>
              <Link href="/dashboard/match" className="btn btn-secondary mt-auto w-full justify-center">К матч-центру</Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
