import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { overall, type Player } from '@/lib/game/types';
import type { TeamMatchStats } from '@/lib/game/engine';
import MatchViewer from '@/components/MatchViewer';
import { markViewed, skipMatch } from '../../actions';
import { Eye, SkipForward } from 'lucide-react';

type ClubMeta = { name: string; short_name: string; primary_color: string; secondary_color: string };
type RP = { name: string; x: number; y: number; position: string };
type Lineups = { home: { players: RP[] }; away: { players: RP[] } };

async function meta(supabase: Awaited<ReturnType<typeof createClient>>, clubId: string) {
  const [{ data: tactics }, { data: lineup }] = await Promise.all([
    supabase.from('tactics').select('formation_id').eq('club_id', clubId).maybeSingle(),
    supabase.from('lineup_slots').select('players(*)').eq('club_id', clubId).eq('is_starter', true),
  ]);
  const starters = (lineup ?? []).map((l) => l.players as unknown as Player);
  const ovr = starters.length ? Math.round(starters.reduce((s, p) => s + overall(p), 0) / starters.length) : null;
  return { formation: tactics?.formation_id ?? null, ovr };
}

export default async function LivePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: fixture } = await supabase
    .from('fixtures')
    .select('id, home_club_id, away_club_id, lifecycle, snapshot, home:home_club_id(name, short_name, primary_color, secondary_color), away:away_club_id(name, short_name, primary_color, secondary_color)')
    .eq('id', id).maybeSingle();
  if (!fixture) redirect('/dashboard');

  const { data: myClub } = await supabase.from('clubs').select('id').eq('owner_id', user.id).maybeSingle();
  const isParticipant = myClub && (fixture.home_club_id === myClub.id || fixture.away_club_id === myClub.id);
  const published = fixture.lifecycle === 'published';
  if (!published && !isParticipant) redirect('/dashboard/match');
  // Смотреть можно только рассчитанный матч
  if (!published && fixture.lifecycle !== 'simulated_hidden') redirect(`/dashboard/match/${id}`);

  const home = fixture.home as unknown as ClubMeta;
  const away = fixture.away as unknown as ClubMeta;

  let lineups: Lineups | undefined;
  let stats: { home: TeamMatchStats; away: TeamMatchStats } | null = null;
  if (published) {
    const snap = fixture.snapshot as { lineups?: Lineups; stats?: { home: TeamMatchStats; away: TeamMatchStats } } | null;
    lineups = snap?.lineups; stats = snap?.stats ?? null;
  } else {
    const admin = createAdminClient();
    const { data: sim } = await admin.from('fixture_simulations').select('lineups').eq('fixture_id', id).maybeSingle();
    lineups = (sim?.lineups as Lineups) ?? undefined;
  }

  const [hMeta, aMeta] = await Promise.all([meta(supabase, fixture.home_club_id), meta(supabase, fixture.away_club_id)]);
  const showFinish = isParticipant && !published; // после просмотра — опубликовать/отчёт

  return (
    <div className="app-content max-w-[1400px]">
      <div className="flex items-center justify-between mb-4">
        <Link href={published ? `/dashboard/match/${id}/report` : '/dashboard/match'} className="text-sm text-[var(--text-muted)] hover:text-[var(--text-primary)]">← {published ? 'К отчёту' : 'Назад'}</Link>
        <span className="eyebrow">{published ? 'Повтор матча' : 'Прямой эфир'}</span>
      </div>

      {lineups ? (
        <MatchViewer
          fixtureId={fixture.id}
          homeClubId={fixture.home_club_id}
          myClubId={myClub?.id ?? null}
          home={{ name: home.name, short: home.short_name, color: home.primary_color, textColor: home.secondary_color, formation: hMeta.formation, ovr: hMeta.ovr, players: lineups.home.players }}
          away={{ name: away.name, short: away.short_name, color: away.primary_color, textColor: away.secondary_color, formation: aMeta.formation, ovr: aMeta.ovr, players: lineups.away.players }}
          stats={stats as unknown as { home: Record<string, number>; away: Record<string, number> } ?? null}
          reportHref={`/dashboard/match/${id}/report`}
        />
      ) : (
        <p className="text-sm text-[var(--text-muted)] py-10 text-center">Нет данных матча для просмотра.</p>
      )}

      {showFinish && (
        <div className="mt-5 flex flex-wrap gap-3 justify-center">
          <form action={markViewed}>
            <input type="hidden" name="fixtureId" value={fixture.id} />
            <button className="btn btn-primary"><Eye size={16} /> Досмотрел — к отчёту</button>
          </form>
          <form action={skipMatch}>
            <input type="hidden" name="fixtureId" value={fixture.id} />
            <button className="btn btn-secondary"><SkipForward size={16} /> Пропустить</button>
          </form>
        </div>
      )}
    </div>
  );
}
