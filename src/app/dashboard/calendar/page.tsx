import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { PageHeader, ClubBadge } from '@/components/ui';
import { Bot, User as UserIcon, ChevronRight } from 'lucide-react';

const Crest = ClubBadge;
type ClubMeta = { id: string; owner_id: string | null; name: string; short_name: string; primary_color: string; secondary_color: string };

function statusLabel(lifecycle: string, iSubmitted: boolean, oppReady: boolean): { text: string; color: string } {
  switch (lifecycle) {
    case 'simulated_hidden': return { text: 'Готов к просмотру', color: 'var(--accent)' };
    case 'simulating': return { text: 'Матч рассчитывается…', color: 'var(--text-secondary)' };
    default:
      if (iSubmitted) return { text: oppReady ? 'Оба готовы' : 'Ты готов — ждём соперника', color: 'var(--accent)' };
      return { text: 'Подготовка', color: 'var(--text-muted)' };
  }
}

export default async function CalendarPage() {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  const { data: season } = await supabase.from('seasons').select('id, number').eq('is_current', true).maybeSingle();

  const sel = 'id, round, kind, lifecycle, home_ready_at, away_ready_at, home_score, away_score, scheduled_at, home:home_club_id(id, owner_id, name, short_name, primary_color, secondary_color), away:away_club_id(id, owner_id, name, short_name, primary_color, secondary_color)';

  const [{ data: upRows }, { data: prevRows }] = await Promise.all([
    supabase.from('fixtures').select(sel)
      .or(`home_club_id.eq.${club.id},away_club_id.eq.${club.id}`)
      .not('lifecycle', 'in', '(published,cancelled)')
      .order('round', { ascending: true }).order('scheduled_at', { ascending: true }).limit(5),
    supabase.from('fixtures').select(sel)
      .or(`home_club_id.eq.${club.id},away_club_id.eq.${club.id}`)
      .eq('lifecycle', 'published').order('round', { ascending: false }).order('scheduled_at', { ascending: false }).limit(8),
  ]);
  const upcoming = upRows ?? [];
  const previous = prevRows ?? [];

  // Мои submissions по ближайшим матчам (RLS: видно только своё)
  const upIds = upcoming.map((f) => f.id);
  const { data: subs } = upIds.length
    ? await supabase.from('fixture_submissions').select('fixture_id').eq('club_id', club.id).in('fixture_id', upIds)
    : { data: [] };
  const submitted = new Set((subs ?? []).map((s) => s.fixture_id));

  // Имена менеджеров-соперников
  const oppOwnerIds = [...new Set([...upcoming, ...previous].flatMap((f) => {
    const h = f.home as unknown as ClubMeta, a = f.away as unknown as ClubMeta;
    const opp = h.id === club.id ? a : h;
    return opp.owner_id ? [opp.owner_id] : [];
  }))];
  const { data: profs } = oppOwnerIds.length
    ? await supabase.from('profiles').select('id, username').in('id', oppOwnerIds)
    : { data: [] };
  const nameByOwner = new Map((profs ?? []).map((p) => [p.id, p.username]));

  const oppOf = (f: { home: unknown; away: unknown }) => {
    const h = f.home as unknown as ClubMeta, a = f.away as unknown as ClubMeta;
    const isHome = h.id === club.id;
    return { opp: (isHome ? a : h), isHome };
  };

  return (
    <div className="app-content max-w-[860px]">
      <PageHeader title="Календарь" subtitle={season ? `Сезон ${season.number}` : 'Сезон ещё не начат'} />

      <h3 className="mb-2">Ближайшие матчи</h3>
      {upcoming.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)] py-6">Нет запланированных матчей. Начни сезон в Матч-центре.</p>
      ) : (
        <div className="space-y-2 mb-9">
          {upcoming.map((f) => {
            const { opp, isHome } = oppOf(f);
            const oppReady = isHome ? !!f.away_ready_at : !!f.home_ready_at;
            const st = statusLabel(f.lifecycle, submitted.has(f.id), oppReady);
            const isBot = !opp.owner_id;
            const href = f.lifecycle === 'simulated_hidden' ? `/dashboard/match/${f.id}` : '/dashboard/match';
            return (
              <Link key={f.id} href={href}
                className="data-row flex items-center gap-4 py-3 px-3 rounded-[var(--radius)] border border-[var(--border)]">
                <div className="text-center shrink-0 w-12">
                  <div className="eyebrow">{f.kind === 'friendly' ? 'ТМ' : `Тур ${f.round}`}</div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{isHome ? 'дома' : 'в гостях'}</div>
                </div>
                <Crest short={opp.short_name} primary={opp.primary_color} secondary={opp.secondary_color} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="font-medium truncate">{opp.name}</div>
                  <div className="text-[11px] text-[var(--text-muted)] inline-flex items-center gap-1">
                    {isBot ? <><Bot size={11} /> BOT</> : <><UserIcon size={11} /> @{nameByOwner.get(opp.owner_id!) ?? 'manager'}</>}
                  </div>
                </div>
                <div className="text-xs font-medium shrink-0" style={{ color: st.color }}>{st.text}</div>
                <ChevronRight size={15} className="text-[var(--text-muted)] shrink-0" />
              </Link>
            );
          })}
        </div>
      )}

      <h3 className="mb-2">Сыгранные</h3>
      {previous.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)] py-6">Ещё нет завершённых матчей.</p>
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {previous.map((f) => {
            const { opp, isHome } = oppOf(f);
            const my = isHome ? f.home_score : f.away_score;
            const th = isHome ? f.away_score : f.home_score;
            const color = my > th ? 'var(--accent)' : my < th ? 'var(--red)' : 'var(--text-secondary)';
            return (
              <Link key={f.id} href={`/dashboard/match/${f.id}`} className="data-row flex items-center gap-4 py-3 px-3 rounded-lg">
                <div className="eyebrow w-12 text-center shrink-0">{f.kind === 'friendly' ? 'ТМ' : `Тур ${f.round}`}</div>
                <Crest short={opp.short_name} primary={opp.primary_color} secondary={opp.secondary_color} size={30} />
                <span className="font-medium truncate flex-1">{opp.name}</span>
                <span className="stat-num tabular text-base px-2" style={{ color }}>{my} : {th}</span>
                <ChevronRight size={15} className="text-[var(--text-muted)] shrink-0" />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
