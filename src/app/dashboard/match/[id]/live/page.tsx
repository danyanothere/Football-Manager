import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { overall, type Player } from '@/lib/game/types';
import type { TeamMatchStats } from '@/lib/game/engine';
import MatchViewer from '@/components/MatchViewer';
import { instantResult, finishWatch, subLive } from '../../actions';
import { MAX_SUBSTITUTIONS } from '@/lib/game/config';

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
  // Смотреть можно только рассчитанный/опубликованный матч; иначе назад к гейту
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

  // Данные для ручных замен (только live-участник)
  type PP = { id: string; name: string; pos: string; fitness: number };
  let sub: { subsUsed: number; max: number; starters: PP[]; bench: PP[] } | undefined;
  if (!published && isParticipant && myClub) {
    const admin = createAdminClient();
    const side: 'home' | 'away' = fixture.home_club_id === myClub.id ? 'home' : 'away';
    const [{ data: mySub }, { data: sim }] = await Promise.all([
      admin.from('fixture_submissions').select('starters, bench').eq('fixture_id', id).eq('club_id', myClub.id).maybeSingle(),
      admin.from('fixture_simulations').select('factors').eq('fixture_id', id).maybeSingle(),
    ]);
    const manual = ((sim?.factors as { manualSubs?: { side: string; outId: string; inId: string }[] })?.manualSubs ?? []).filter((m) => m.side === side);
    const outIds = new Set(manual.map((m) => m.outId)), inIds = new Set(manual.map((m) => m.inId));
    const starterIds: string[] = ((mySub?.starters as { player_id: string }[]) ?? []).map((s) => s.player_id);
    const benchIds: string[] = (mySub?.bench as string[]) ?? [];
    const fieldIds = [...starterIds.filter((x) => !outIds.has(x)), ...manual.map((m) => m.inId)];
    const availBench = benchIds.filter((x) => !inIds.has(x));
    const ids = [...new Set([...fieldIds, ...availBench])];
    const { data: pls } = ids.length ? await admin.from('players').select('id, first_name, last_name, primary_position, position, fitness, is_injured').in('id', ids) : { data: [] };
    const byId = new Map((pls ?? []).map((p) => [p.id, p]));
    const mk = (pid: string): PP | null => { const p = byId.get(pid); return p ? { id: pid, name: (p.last_name || p.first_name || '').trim(), pos: p.primary_position ?? p.position, fitness: Number(p.fitness ?? 100) } : null; };
    sub = {
      subsUsed: manual.length, max: MAX_SUBSTITUTIONS,
      starters: fieldIds.map(mk).filter(Boolean) as PP[],
      bench: availBench.filter((id) => !byId.get(id)?.is_injured).map(mk).filter(Boolean) as PP[],
    };
  }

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
          reportHref={published ? `/dashboard/match/${id}/report` : undefined}
          instantAction={published ? undefined : instantResult}
          finishAction={published ? undefined : finishWatch}
          sub={sub}
          subAction={published ? undefined : subLive}
        />
      ) : (
        <p className="text-sm text-[var(--text-muted)] py-10 text-center">Нет данных матча для просмотра.</p>
      )}
    </div>
  );
}
