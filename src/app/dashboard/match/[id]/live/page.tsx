import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { overall, type Player } from '@/lib/game/types';
import type { TeamMatchStats } from '@/lib/game/engine';
import MatchViewer from '@/components/MatchViewer';
import LiveMatch from '@/components/LiveMatch';
import { createSession } from '@/lib/game/matchSession';
import { liveAdvance, liveCommand, liveFinalize, liveControl } from '../../actions';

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
    .select('id, home_club_id, away_club_id, lifecycle, snapshot, home:home_club_id(owner_id, name, short_name, primary_color, secondary_color), away:away_club_id(owner_id, name, short_name, primary_color, secondary_color)')
    .eq('id', id).maybeSingle();
  if (!fixture) redirect('/dashboard');

  const { data: myClub } = await supabase.from('clubs').select('id').eq('owner_id', user.id).maybeSingle();
  const isParticipant = myClub && (fixture.home_club_id === myClub.id || fixture.away_club_id === myClub.id);
  const published = fixture.lifecycle === 'published';
  if (!published && !isParticipant) redirect('/dashboard/match');

  const home = fixture.home as unknown as ClubMeta;
  const away = fixture.away as unknown as ClubMeta;
  const [hMeta, aMeta] = await Promise.all([meta(supabase, fixture.home_club_id), meta(supabase, fixture.away_club_id)]);

  // ---- ПОВТОР завершённого матча (сохранённый таймлайн, без движка) ----
  if (published) {
    const snap = fixture.snapshot as { lineups?: Lineups; stats?: { home: TeamMatchStats; away: TeamMatchStats } } | null;
    const lineups = snap?.lineups;
    return (
      <div className="app-content max-w-[1400px]">
        <div className="flex items-center justify-between mb-4">
          <Link href={`/dashboard/match/${id}/report`} className="text-sm text-[var(--text-muted)] hover:text-[var(--text-primary)]">← К отчёту</Link>
          <span className="eyebrow">Повтор матча</span>
        </div>
        {lineups ? (
          <MatchViewer fixtureId={fixture.id} homeClubId={fixture.home_club_id} myClubId={myClub?.id ?? null}
            home={{ name: home.name, short: home.short_name, color: home.primary_color, textColor: home.secondary_color, formation: hMeta.formation, ovr: hMeta.ovr, players: lineups.home.players }}
            away={{ name: away.name, short: away.short_name, color: away.primary_color, textColor: away.secondary_color, formation: aMeta.formation, ovr: aMeta.ovr, players: lineups.away.players }}
            stats={snap?.stats as unknown as { home: Record<string, number>; away: Record<string, number> } ?? null}
            reportHref={`/dashboard/match/${id}/report`} />
        ) : <p className="text-sm text-[var(--text-muted)] py-10 text-center">Нет данных матча.</p>}
      </div>
    );
  }

  // ---- LIVE: authoritative session (incremental engine) ----
  const admin = createAdminClient();
  const initial = await createSession(admin, id); // идемпотентно: создаёт или возвращает текущий
  if (!initial) redirect(`/dashboard/match/${id}`);
  const mySide: 'home' | 'away' = fixture.home_club_id === myClub!.id ? 'home' : 'away';
  const hvh = !!((fixture.home as unknown as { owner_id: string | null }).owner_id && (fixture.away as unknown as { owner_id: string | null }).owner_id);

  return (
    <div className="app-content max-w-[1400px]">
      <div className="flex items-center justify-between mb-4">
        <Link href="/dashboard/match" className="text-sm text-[var(--text-muted)] hover:text-[var(--text-primary)]">← Назад</Link>
        <span className="eyebrow text-[var(--accent)]">Прямой эфир</span>
      </div>
      <LiveMatch
        fixtureId={id} homeClubId={fixture.home_club_id} mySide={mySide} hvh={hvh}
        home={{ name: home.name, short: home.short_name, color: home.primary_color, textColor: home.secondary_color, ovr: hMeta.ovr }}
        away={{ name: away.name, short: away.short_name, color: away.primary_color, textColor: away.secondary_color, ovr: aMeta.ovr }}
        initial={initial} advanceAction={liveAdvance} commandAction={liveCommand} finalizeAction={liveFinalize} controlAction={liveControl}
      />
    </div>
  );
}
