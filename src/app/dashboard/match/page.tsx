import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { playFriendly, startSeason } from './actions';
import { PageHeader, ClubBadge } from '@/components/ui';
import { overall, type Player } from '@/lib/game/types';
import { Swords, CalendarDays, ChevronRight } from 'lucide-react';

const Crest = ClubBadge;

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
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  const sel = 'id, home_score, away_score, created_at, home:home_club_id(name, short_name, primary_color, secondary_color), away:away_club_id(name, short_name, primary_color, secondary_color)';
  const { data: recent } = await supabase
    .from('fixtures').select(sel)
    .or(`home_club_id.eq.${club.id},away_club_id.eq.${club.id}`)
    .eq('status', 'finished').order('created_at', { ascending: false }).limit(8);

  const { data: upcoming } = await supabase
    .from('fixtures')
    .select('id, scheduled_at, home:home_club_id(id, name, short_name, primary_color, secondary_color), away:away_club_id(id, name, short_name, primary_color, secondary_color)')
    .or(`home_club_id.eq.${club.id},away_club_id.eq.${club.id}`)
    .eq('status', 'scheduled').order('scheduled_at', { ascending: true }).limit(1);

  const next = upcoming?.[0];
  const nextOpp = next ? ((next.home as unknown as { id: string }).id === club.id ? next.away : next.home) as unknown as { id: string; name: string; short_name: string; primary_color: string; secondary_color: string } : null;

  const homeMeta = await teamMeta(supabase, club.id);
  const oppMeta = nextOpp ? await teamMeta(supabase, nextOpp.id) : null;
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
          <span className="eyebrow">{next ? 'Следующий матч' : 'Товарищеский матч'}</span>
        </div>
        <div className="px-8 py-9 grid grid-cols-[1fr_auto_1fr] items-center gap-6">
          <div className="flex flex-col items-center gap-3 text-center">
            <Crest short={club.short_name} primary={club.primary_color} secondary={club.secondary_color} size={64} />
            <div>
              <div className="font-semibold">{club.name}</div>
              <div className="text-xs text-[var(--text-muted)] tabular mt-0.5">{metaLine(homeMeta) || '—'}</div>
            </div>
          </div>
          <div className="text-center">
            <div className="stat-num text-3xl text-[var(--text-muted)] tracking-widest">VS</div>
          </div>
          <div className="flex flex-col items-center gap-3 text-center">
            {nextOpp ? (
              <>
                <Crest short={nextOpp.short_name} primary={nextOpp.primary_color} secondary={nextOpp.secondary_color} size={64} />
                <div>
                  <div className="font-semibold">{nextOpp.name}</div>
                  {oppMeta && <div className="text-xs text-[var(--text-muted)] tabular mt-0.5">{metaLine(oppMeta) || '—'}</div>}
                </div>
              </>
            ) : (
              <>
                <div className="grid place-items-center border border-dashed border-[var(--border-strong)] text-[var(--text-muted)]" style={{ width: 64, height: 64, borderRadius: 18 }}>?</div>
                <div className="font-semibold text-[var(--text-secondary)]">Случайный соперник</div>
              </>
            )}
          </div>
        </div>
        <div className="px-8 pb-8 flex flex-wrap gap-3 justify-center">
          <form action={playFriendly}><button className="btn btn-primary">Провести матч</button></form>
          <form action={startSeason}><button className="btn btn-secondary"><CalendarDays size={16} /> Запустить сезон</button></form>
        </div>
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
            const win = (f.home_score !== f.away_score);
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
