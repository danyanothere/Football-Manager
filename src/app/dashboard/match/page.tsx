import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { playFriendly, startSeason, submitLineup } from './actions';
import { PageHeader, ClubBadge } from '@/components/ui';
import AutoRefresh from '@/components/AutoRefresh';
import { overall, type Player, type PositionType } from '@/lib/game/types';
import { Swords, CalendarDays, ChevronRight, AlertTriangle, CheckCircle2, Clock, Play, User as UserIcon, Bot } from 'lucide-react';

const Crest = ClubBadge;

// Код слота -> натуральная группа позиции (для проверки «не на своём месте»)
const SLOT_TO_POS: Record<string, PositionType> = {
  GK: 'GK', LB: 'DEF', LCB: 'DEF', CB: 'DEF', RCB: 'DEF', RB: 'DEF', LWB: 'DEF', RWB: 'DEF',
  CDM: 'MID', LCM: 'MID', CM: 'MID', RCM: 'MID', CAM: 'MID', LM: 'MID', RM: 'MID',
  LW: 'FWD', RW: 'FWD', LST: 'FWD', ST: 'FWD', RST: 'FWD', CF: 'FWD',
};

type StarterRow = { slot: string | null; players: { first_name: string; last_name: string; position: PositionType; is_injured?: boolean; fitness?: number } };

// Предупреждения «требует внимания» перед матчем (по текущему составу пользователя)
async function preMatchWarnings(
  supabase: Awaited<ReturnType<typeof createClient>>,
  clubId: string,
  oppStyle?: string | null,
): Promise<string[]> {
  const [{ data: lineup }, { data: tactics }] = await Promise.all([
    supabase.from('lineup_slots').select('slot, players(first_name, last_name, position, is_injured, fitness)').eq('club_id', clubId).eq('is_starter', true),
    supabase.from('tactics').select('defensive_line').eq('club_id', clubId).maybeSingle(),
  ]);
  const starters = (lineup ?? []) as unknown as StarterRow[];
  const w: string[] = [];
  if (starters.length < 11) w.push(`В основе только ${starters.length} из 11 игроков.`);
  if (!starters.some((s) => s.players?.position === 'GK')) w.push('Нет вратаря в стартовом составе.');

  const injured = starters.filter((s) => s.players?.is_injured).map((s) => s.players.last_name);
  if (injured.length) w.push(`Травмированные в основе: ${injured.join(', ')}.`);

  const tired = starters.filter((s) => (s.players?.fitness ?? 100) < 55).map((s) => `${s.players.last_name} (${Math.round(s.players.fitness ?? 0)}%)`);
  if (tired.length) w.push(`Уставшие игроки: ${tired.join(', ')}.`);

  const outOfPos = starters.filter((s) => s.slot && SLOT_TO_POS[s.slot] && s.players?.position !== SLOT_TO_POS[s.slot] && s.players?.position !== 'GK' && SLOT_TO_POS[s.slot] !== 'GK').map((s) => s.players.last_name);
  if (outOfPos.length) w.push(`Не на своей позиции: ${outOfPos.slice(0, 4).join(', ')}${outOfPos.length > 4 ? '…' : ''}.`);

  const line = tactics?.defensive_line ?? 50;
  if (line > 70 && oppStyle === 'quick_attack') w.push('Высокая линия обороны против быстрых атак соперника — риск контратак.');

  return w;
}

// Схема + средний OVR основы клуба
async function teamMeta(supabase: Awaited<ReturnType<typeof createClient>>, clubId: string) {
  const [{ data: tactics }, { data: lineup }] = await Promise.all([
    supabase.from('tactics').select('formation_id').eq('club_id', clubId).maybeSingle(),
    supabase.from('lineup_slots').select('players(*)').eq('club_id', clubId).eq('is_starter', true),
  ]);
  const starters = (lineup ?? []).map((l) => l.players as unknown as Player);
  const ovr = starters.length ? Math.round(starters.reduce((s, p) => s + overall(p), 0) / starters.length) : null;
  return { formation: tactics?.formation_id ?? null, ovr };
}

export default async function MatchLobby() {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  // Волна 1: последние матчи, ближайший матч и данные своей команды — параллельно.
  const sel = 'id, home_score, away_score, created_at, home:home_club_id(name, short_name, primary_color, secondary_color), away:away_club_id(name, short_name, primary_color, secondary_color)';
  const mine = `home_club_id.eq.${club.id},away_club_id.eq.${club.id}`;
  const [{ data: recent }, { data: upcoming }, homeMeta] = await Promise.all([
    supabase.from('fixtures').select(sel).or(mine)
      .eq('status', 'finished').order('created_at', { ascending: false }).limit(8),
    supabase.from('fixtures')
      .select('id, scheduled_at, round, lifecycle, kind, home_ready_at, away_ready_at, home:home_club_id(id, owner_id, name, short_name, primary_color, secondary_color), away:away_club_id(id, owner_id, name, short_name, primary_color, secondary_color)')
      .or(mine).not('lifecycle', 'in', '(published,cancelled)')
      .order('round', { ascending: true }).order('scheduled_at', { ascending: true }).limit(1),
    teamMeta(supabase, club.id),
  ]);

  const next = upcoming?.[0];
  const isHome = next ? (next.home as unknown as { id: string }).id === club.id : false;
  const nextOpp = next ? (isHome ? next.away : next.home) as unknown as { id: string; owner_id: string | null; name: string; short_name: string; primary_color: string; secondary_color: string } : null;

  // Кто соперник — человек или бот (единый источник: owner_id)
  const oppIsBot = nextOpp ? !nextOpp.owner_id : false;
  const none = Promise.resolve({ data: null });

  // Волна 2: всё, что зависит от ближайшего матча, — параллельно.
  const [{ data: oppProfile }, { data: mySub }, { data: oppTactics }, oppMeta] = await Promise.all([
    nextOpp?.owner_id ? supabase.from('profiles').select('username').eq('id', nextOpp.owner_id).maybeSingle() : none,
    // Подтвердил ли пользователь состав на этот матч (RLS: видно только своё)
    next ? supabase.from('fixture_submissions').select('id').eq('fixture_id', next.id).eq('club_id', club.id).maybeSingle() : none,
    nextOpp ? supabase.from('tactics').select('style').eq('club_id', nextOpp.id).maybeSingle() : none,
    nextOpp ? teamMeta(supabase, nextOpp.id) : Promise.resolve(null),
  ]);
  const iSubmitted = !!mySub;
  const lifecycle = next?.lifecycle ?? null;
  const simulated = lifecycle === 'simulated_hidden';
  const ready = lifecycle === 'ready' || simulated;          // матч готов к старту
  const waitingOpponent = !!next && iSubmitted && !ready;    // ждём соперника-человека

  // Предупреждения показываем, пока пользователь ещё не зафиксировал состав
  const warnings = next && !iSubmitted && !simulated ? await preMatchWarnings(supabase, club.id, (oppTactics as { style?: string } | null)?.style) : [];

  const metaLine = (m: { formation: string | null; ovr: number | null }) =>
    [m.formation, m.ovr != null ? `OVR ${m.ovr}` : null].filter(Boolean).join(' · ');

  return (
    <div className="app-content">
      <PageHeader title="Матч-центр" subtitle="Проведи товарищеский матч или запусти сезон" />

      {/* Hero VS */}
      <div className="rounded-[var(--radius-lg)] border border-[var(--border)] overflow-hidden mb-8"
        style={{ background: 'linear-gradient(160deg, var(--surface-2), var(--surface))' }}>
        <div className="px-6 py-3 border-b border-[var(--border)] flex items-center gap-2">
          <Swords size={15} className="text-[var(--accent)]" />
          <span className="eyebrow">{next ? `Тур ${next.round} · ${isHome ? 'дома' : 'в гостях'}` : 'Товарищеский матч'}</span>
        </div>
        <div className="px-8 py-9 grid grid-cols-[1fr_auto_1fr] items-center gap-6">
          {next ? (
            <>
              <SideBlock label="Дома" club={next.home as unknown as SideClub} mine={isHome} meta={metaLine(isHome ? homeMeta : oppMeta!)}
                bot={!isHome && oppIsBot} username={!isHome ? oppProfile?.username : undefined} />
              <div className="text-center"><div className="stat-num text-3xl text-[var(--text-muted)] tracking-widest">VS</div></div>
              <SideBlock label="Гости" club={next.away as unknown as SideClub} mine={!isHome} meta={metaLine(!isHome ? homeMeta : oppMeta!)}
                bot={isHome && oppIsBot} username={isHome ? oppProfile?.username : undefined} />
            </>
          ) : (
            <>
              <SideBlock label="Дома" club={club as unknown as SideClub} mine meta={metaLine(homeMeta)} />
              <div className="text-center"><div className="stat-num text-3xl text-[var(--text-muted)] tracking-widest">VS</div></div>
              <div className="flex flex-col items-center gap-2 text-center">
                <span className="eyebrow text-[10px]">Гости</span>
                <div className="grid place-items-center border border-dashed border-[var(--border-strong)] text-[var(--text-muted)]" style={{ width: 64, height: 64, borderRadius: 18 }}>?</div>
                <div className="font-semibold text-[var(--text-secondary)]">Случайный соперник</div>
              </div>
            </>
          )}
        </div>
        {warnings.length > 0 && (
          <div className="mx-8 mb-6 rounded-[var(--radius)] border border-[color:color-mix(in_srgb,#f59e0b_45%,var(--border))] px-4 py-3"
            style={{ background: 'color-mix(in srgb, #f59e0b 8%, transparent)' }}>
            <div className="flex items-center gap-2 mb-1.5">
              <AlertTriangle size={14} className="text-[#f59e0b]" />
              <span className="eyebrow text-[#f59e0b]">Требует внимания</span>
            </div>
            <ul className="text-sm text-[var(--text-secondary)] space-y-1">
              {warnings.map((wr, i) => <li key={i} className="flex gap-2"><span className="text-[#f59e0b]">•</span>{wr}</li>)}
            </ul>
          </div>
        )}
        <div className="px-8 pb-8 flex flex-col items-center gap-3">
          {waitingOpponent && <AutoRefresh clubId={club.id} />}
          <div className="flex flex-wrap gap-3 justify-center">
            {!next ? (
              <form action={startSeason}><button className="btn btn-primary"><CalendarDays size={16} /> Начать сезон</button></form>
            ) : ready ? (
              <Link href={`/dashboard/match/${next.id}`} className="btn btn-primary"><Play size={16} /> Открыть матч</Link>
            ) : !iSubmitted ? (
              <form action={submitLineup}>
                <input type="hidden" name="fixtureId" value={next.id} />
                <button className="btn btn-primary"><CheckCircle2 size={16} /> Подтвердить состав</button>
              </form>
            ) : (
              <div className="inline-flex items-center gap-2 text-sm text-[var(--accent)] font-medium px-4 py-2 rounded-[var(--radius)]"
                style={{ background: 'var(--accent-soft)' }}>
                <CheckCircle2 size={16} /> Ты готов
                <span className="text-[var(--text-muted)] font-normal inline-flex items-center gap-1 ml-1">
                  <Clock size={13} /> ожидаем соперника…
                </span>
              </div>
            )}
          </div>
          {next && !iSubmitted && !ready && (
            <p className="text-xs text-[var(--text-muted)] text-center max-w-sm">
              После подтверждения состав и тактика на этот матч будут зафиксированы.
            </p>
          )}
        </div>
      </div>

      {/* Товарищеский — отдельное действие, не соседняя CTA */}
      <div className="flex items-center justify-between gap-4 rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--surface-2)] px-5 py-4 mb-8">
        <div>
          <div className="font-semibold text-sm">Товарищеский матч</div>
          <div className="text-xs text-[var(--text-muted)] mt-0.5">Быстрый матч против бота — без влияния на таблицу</div>
        </div>
        <form action={playFriendly}><button className="btn btn-secondary"><Swords size={15} /> Новый товарищеский</button></form>
      </div>

      {/* Recent */}
      <SectionTitle>Последние матчи</SectionTitle>
      {(!recent || recent.length === 0) ? (
        <p className="text-[var(--text-muted)] text-sm py-6">Пока нет сыгранных матчей. Проведи первый матч выше.</p>
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {recent.map((f) => {
            const h = f.home as unknown as { name: string; short_name: string; primary_color: string; secondary_color: string };
            const a = f.away as unknown as { name: string; short_name: string; primary_color: string; secondary_color: string };
            return (
              <Link key={f.id} href={`/dashboard/match/${f.id}`}
                className="data-row flex items-center gap-4 py-3 px-2 rounded-lg">
                <div className="flex items-center gap-2.5 flex-1 justify-end min-w-0">
                  <span className="font-medium truncate text-right">{h.name}</span>
                  <Crest short={h.short_name} primary={h.primary_color} secondary={h.secondary_color} size={30} />
                </div>
                <div className="stat-num text-lg tabular px-3 min-w-[72px] text-center">{f.home_score} : {f.away_score}</div>
                <div className="flex items-center gap-2.5 flex-1 min-w-0">
                  <Crest short={a.short_name} primary={a.primary_color} secondary={a.secondary_color} size={30} />
                  <span className="font-medium truncate">{a.name}</span>
                </div>
                <ChevronRight size={16} className="text-[var(--text-muted)] shrink-0" />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-2">{children}</h3>;
}

type SideClub = { name: string; short_name: string; primary_color: string; secondary_color: string };
function SideBlock({ label, club, mine, meta, bot, username }: {
  label: string; club: SideClub; mine?: boolean; meta: string; bot?: boolean; username?: string;
}) {
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <span className="eyebrow text-[10px]">{label}</span>
      <Crest short={club.short_name} primary={club.primary_color} secondary={club.secondary_color} size={64} />
      <div>
        <div className="font-semibold">{club.name}{mine && <span className="ml-1.5 text-[11px] font-bold text-[var(--accent)]">ВЫ</span>}</div>
        {!mine && (bot !== undefined) && (
          <div className="text-xs text-[var(--text-muted)] mt-0.5 inline-flex items-center gap-1">
            {bot ? <><Bot size={12} /> BOT</> : <><UserIcon size={12} /> @{username ?? 'manager'}</>}
          </div>
        )}
        <div className="text-xs text-[var(--text-muted)] tabular mt-0.5">{meta || '—'}</div>
      </div>
    </div>
  );
}
