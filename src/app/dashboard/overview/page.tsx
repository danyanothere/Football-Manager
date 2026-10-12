import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ensureLineup } from '@/lib/game/league';
import { overall, type Player } from '@/lib/game/types';
import { PageHeader, ClubBadge, StatStrip, MoneyValue, formatMoney } from '@/components/ui';
import { Swords, ChevronRight } from 'lucide-react';

type ClubMini = { id: string; name: string; short_name: string; primary_color: string; secondary_color: string };

async function teamOvrFormation(supabase: Awaited<ReturnType<typeof createClient>>, clubId: string) {
  const [{ data: tactics }, { data: lineup }] = await Promise.all([
    supabase.from('tactics').select('formation_id').eq('club_id', clubId).maybeSingle(),
    supabase.from('lineup_slots').select('players(*)').eq('club_id', clubId).eq('is_starter', true),
  ]);
  const starters = (lineup ?? []).map((l) => l.players as unknown as Player);
  const ovr = starters.length ? Math.round(starters.reduce((s, p) => s + overall(p), 0) / starters.length) : null;
  return { formation: tactics?.formation_id ?? null, ovr };
}

export default async function OverviewPage() {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  // Волна 1: проверка состава и все независимые чтения — параллельно.
  const fxSel = 'id, scheduled_at, status, home_score, away_score, home:home_club_id(id,name,short_name,primary_color,secondary_color), away:away_club_id(id,name,short_name,primary_color,secondary_color)';
  const mine = `home_club_id.eq.${club.id},away_club_id.eq.${club.id}`;
  const [, { data: season }, { data: upcoming }, { data: recent }, { data: squad }, { data: lastTx }] = await Promise.all([
    ensureLineup(createAdminClient(), club.id),
    supabase.from('seasons').select('id, number').eq('is_current', true).maybeSingle(),
    // Следующий матч
    supabase.from('fixtures').select(fxSel).or(mine).eq('status', 'scheduled').order('scheduled_at', { ascending: true }).limit(1),
    // Последние матчи
    supabase.from('fixtures').select(fxSel).or(mine).eq('status', 'finished').order('created_at', { ascending: false }).limit(3),
    // Состав
    supabase.from('players').select('*').eq('club_id', club.id),
    // Последняя финансовая операция
    supabase.from('transactions').select('*').eq('club_id', club.id).order('created_at', { ascending: false }).limit(1),
  ]);
  const next = upcoming?.[0];
  const opp = next ? ((next.home as unknown as ClubMini).id === club.id ? next.away : next.home) as unknown as ClubMini : null;

  // Волна 2: то, что зависит от волны 1 (таблица сезона, OVR и схема после проверки состава).
  const [standRows, homeMeta, oppMeta] = await Promise.all([
    season ? supabase.from('season_clubs').select('club_id, points, gf, ga').eq('season_id', season.id).then((r) => r.data) : Promise.resolve(null),
    teamOvrFormation(supabase, club.id),
    opp ? teamOvrFormation(supabase, opp.id) : Promise.resolve(null),
  ]);

  // Позиция в таблице
  let position: number | null = null;
  if (standRows) {
    const table = [...standRows].sort((a, b) => b.points - a.points || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
    const idx = table.findIndex((r) => r.club_id === club.id);
    if (idx >= 0) position = idx + 1;
  }

  const players = (squad ?? []) as Player[];

  // Требует внимания
  const attention: { name: string; text: string; color: string }[] = [];
  for (const p of players) {
    const nm = `${p.first_name} ${p.last_name}`;
    if (p.is_injured) attention.push({ name: nm, text: `травма${p.injury_matches_remaining ? `, ${p.injury_matches_remaining} матч(а)` : ''}`, color: 'var(--red)' });
    else if ((p.fitness ?? 100) < 55) attention.push({ name: nm, text: `усталость ${p.fitness}%`, color: 'var(--amber)' });
    else if ((p.form ?? 6.5) < 4.5) attention.push({ name: nm, text: `низкая форма ${(p.form ?? 6.5).toFixed(1)}`, color: 'var(--text-muted)' });
  }

  const tx = lastTx?.[0];

  const metaLine = (m: { formation: string | null; ovr: number | null } | null) =>
    m ? [m.formation, m.ovr != null ? `OVR ${m.ovr}` : null].filter(Boolean).join(' · ') : '';

  const resultChip = (f: NonNullable<typeof recent>[number]) => {
    const home = f.home as unknown as ClubMini;
    const isHome = home.id === club.id;
    const my = isHome ? f.home_score : f.away_score;
    const th = isHome ? f.away_score : f.home_score;
    const r = my > th ? 'В' : my < th ? 'П' : 'Н';
    const color = r === 'В' ? 'var(--accent)' : r === 'П' ? 'var(--red)' : 'var(--amber)';
    return { r, color, my, th, opp: (isHome ? f.away : f.home) as unknown as ClubMini };
  };

  return (
    <div className="app-content">
      <PageHeader title={club.name} subtitle={season ? `Сезон ${season.number}` : 'Межсезонье'}
        right={<ClubBadge short={club.short_name} primary={club.primary_color} secondary={club.secondary_color} size={44} shape={(club.badge_shape ?? "shield")} style={(club.badge_style ?? "split")} />} />

      <div className="grid lg:grid-cols-[1.5fr_1fr] gap-6 items-start">
        {/* Следующий матч */}
        <div className="rounded-[var(--radius-lg)] border border-[var(--border)] overflow-hidden"
          style={{ background: 'linear-gradient(160deg, var(--surface-2), var(--surface))' }}>
          <div className="px-5 py-3 border-b border-[var(--border)] flex items-center gap-2">
            <Swords size={15} className="text-[var(--accent)]" />
            <span className="eyebrow">{next ? 'Следующий матч' : 'Матчи не запланированы'}</span>
          </div>
          <div className="px-6 py-8 grid grid-cols-[1fr_auto_1fr] items-center gap-4">
            <div className="flex flex-col items-center gap-2 text-center">
              <ClubBadge short={club.short_name} primary={club.primary_color} secondary={club.secondary_color} size={56} shape={(club.badge_shape ?? "shield")} style={(club.badge_style ?? "split")} />
              <div className="font-semibold text-sm">{club.name}</div>
              <div className="text-xs text-[var(--text-muted)] tabular">{metaLine(homeMeta) || '—'}</div>
            </div>
            <div className="stat-num text-2xl text-[var(--text-muted)] tracking-widest">VS</div>
            <div className="flex flex-col items-center gap-2 text-center">
              {opp ? (
                <>
                  <ClubBadge short={opp.short_name} primary={opp.primary_color} secondary={opp.secondary_color} size={56} />
                  <div className="font-semibold text-sm">{opp.name}</div>
                  <div className="text-xs text-[var(--text-muted)] tabular">{metaLine(oppMeta) || '—'}</div>
                </>
              ) : (
                <>
                  <div className="grid place-items-center border border-dashed border-[var(--border-strong)] text-[var(--text-muted)]" style={{ width: 56, height: 56, borderRadius: 16 }}>?</div>
                  <div className="font-semibold text-sm text-[var(--text-secondary)]">—</div>
                </>
              )}
            </div>
          </div>
          <div className="px-6 pb-6 flex gap-3 justify-center">
            <Link href="/dashboard/match" className="btn btn-primary btn-sm">В матч-центр</Link>
            <Link href="/dashboard/tactics" className="btn btn-secondary btn-sm">Тактика</Link>
          </div>
        </div>

        {/* Key stats */}
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-px bg-[var(--border)] rounded-[var(--radius-md)] overflow-hidden">
            <div className="bg-[var(--surface)] px-4 py-4">
              <div className="stat-num text-[26px] leading-none">{position ? `#${position}` : '—'}</div>
              <div className="eyebrow mt-2">Место в лиге</div>
            </div>
            <div className="bg-[var(--surface)] px-4 py-4">
              <div className="stat-num text-[26px] leading-none text-[var(--accent)]">{homeMeta.ovr ?? '—'}</div>
              <div className="eyebrow mt-2">Team OVR</div>
            </div>
            <div className="bg-[var(--surface)] px-4 py-4">
              <div className="stat-num text-[22px] leading-none"><MoneyValue value={club.budget} /></div>
              <div className="eyebrow mt-2">Баланс</div>
            </div>
            <div className="bg-[var(--surface)] px-4 py-4">
              <div className="stat-num text-[26px] leading-none">{players.length}</div>
              <div className="eyebrow mt-2">Игроков</div>
            </div>
          </div>

          {/* Последние результаты */}
          <div className="rounded-[var(--radius-md)] border border-[var(--border)] p-4">
            <div className="eyebrow mb-3">Последние результаты</div>
            {(!recent || recent.length === 0) ? (
              <p className="text-sm text-[var(--text-muted)]">Ещё нет сыгранных матчей.</p>
            ) : (
              <div className="space-y-2">
                {recent.map((f) => {
                  const c = resultChip(f);
                  return (
                    <Link key={f.id} href={`/dashboard/match/${f.id}`} className="flex items-center gap-2.5 text-sm data-row rounded-lg px-1.5 py-1">
                      <span className="w-5 h-5 rounded grid place-items-center text-[11px] font-bold" style={{ color: c.color, background: `color-mix(in srgb, ${c.color} 14%, transparent)` }}>{c.r}</span>
                      <span className="tabular font-semibold">{c.my}:{c.th}</span>
                      <span className="text-[var(--text-secondary)] truncate flex-1">{c.opp.name}</span>
                      <ChevronRight size={14} className="text-[var(--text-muted)]" />
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          {/* Требует внимания */}
          <div className="rounded-[var(--radius-md)] border border-[var(--border)] p-4">
            <div className="eyebrow mb-3">Требует внимания</div>
            {attention.length === 0 ? (
              <p className="text-sm text-[var(--text-secondary)]">Команда готова к следующему матчу.</p>
            ) : (
              <div className="space-y-2">
                {attention.slice(0, 5).map((a, i) => (
                  <div key={i} className="flex items-center gap-2.5 text-sm">
                    <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: a.color }} />
                    <span className="font-medium truncate">{a.name}</span>
                    <span className="text-[var(--text-muted)] text-xs ml-auto whitespace-nowrap">{a.text}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {tx && (
            <div className="rounded-[var(--radius-md)] border border-[var(--border)] p-4 flex items-center justify-between">
              <div className="min-w-0"><div className="eyebrow mb-1">Последняя операция</div><div className="text-sm truncate">{tx.description}</div></div>
              <span className={`stat-num text-sm ${tx.amount >= 0 ? 'text-[var(--accent)]' : 'text-[var(--red)]'}`}>{tx.amount >= 0 ? '+' : '−'}{formatMoney(Math.abs(tx.amount))}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
