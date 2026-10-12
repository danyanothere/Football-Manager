import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { ClubBadge } from '@/components/ui';
import PlayerAvatar from '@/components/PlayerAvatar';
import { sendChallenge } from '../../challenges/actions';
import { overall, type Player } from '@/lib/game/types';
import { Bot, User as UserIcon, Swords, Settings, CheckCircle2 } from 'lucide-react';

const money = (n: number) => '€' + Number(n).toLocaleString('ru-RU');
const POS_ORDER: Record<string, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };

export default async function ClubProfile({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string }> }) {
  const [{ id }, { sent }] = await Promise.all([params, searchParams]);
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  // Волна 1: клуб, мой клуб, состав и текущий сезон — независимы, параллельно.
  const [{ data: club }, { data: myClub }, { data: playersRaw }, { data: season }] = await Promise.all([
    supabase.from('clubs').select('*').eq('id', id).maybeSingle(),
    supabase.from('clubs').select('id').eq('owner_id', user.id).maybeSingle(),
    supabase.from('players').select('*').eq('club_id', id),
    supabase.from('seasons').select('id').eq('is_current', true).maybeSingle(),
  ]);
  if (!club) redirect('/dashboard');
  const isOwn = myClub?.id === club.id;
  const isBot = !club.owner_id;

  // Волна 2: менеджер клуба и таблица сезона.
  const [{ data: manager }, rows] = await Promise.all([
    club.owner_id ? supabase.from('profiles').select('username').eq('id', club.owner_id).maybeSingle() : Promise.resolve({ data: null }),
    season ? supabase.from('season_clubs').select('club_id, points, gf, ga, played').eq('season_id', season.id).then((r) => r.data) : Promise.resolve(null),
  ]);

  const players = (playersRaw ?? []) as unknown as (Player & { id: string; age: number; avatar_url?: string | null; market_value: number })[];
  const squad = players.map((p) => ({ ...p, ovr: overall(p) }))
    .sort((a, b) => (POS_ORDER[a.position] - POS_ORDER[b.position]) || b.ovr - a.ovr);
  const teamOvr = squad.length ? Math.round(squad.slice().sort((a, b) => b.ovr - a.ovr).slice(0, 11).reduce((s, p) => s + p.ovr, 0) / Math.min(11, squad.length)) : null;

  // Позиция в текущем сезоне
  let rank: number | null = null, pts: number | null = null, played: number | null = null;
  if (rows) {
    const table = [...rows].sort((a, b) => b.points - a.points || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
    const i = table.findIndex((r) => r.club_id === id);
    if (i >= 0) { rank = i + 1; pts = table[i].points; played = table[i].played; }
  }

  const canChallenge = !isOwn && !isBot && !!myClub;

  return (
    <div className="app-content max-w-[920px]">
      <div className="mb-5"><Link href="/dashboard/table" className="text-sm text-[var(--text-muted)] hover:text-[var(--text-primary)]">← Назад</Link></div>

      {/* Шапка клуба */}
      <div className="rounded-[var(--radius-lg)] border border-[var(--border)] p-6 mb-6 flex flex-wrap items-center gap-5"
        style={{ background: 'linear-gradient(160deg, var(--surface-2), var(--surface))' }}>
        <ClubBadge short={club.short_name} primary={club.primary_color} secondary={club.secondary_color} size={72} />
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-bold leading-tight">{club.name}</h2>
          <div className="text-sm text-[var(--text-muted)] mt-1 inline-flex items-center gap-1.5">
            {isBot ? <><Bot size={14} /> BOT-менеджер</> : <><UserIcon size={14} /> @{manager?.username ?? 'manager'}</>}
          </div>
        </div>
        <div className="flex gap-5 text-center">
          {rank && <div><div className="stat-num text-xl">{rank}</div><div className="eyebrow">место</div></div>}
          {teamOvr && <div><div className="stat-num text-xl">{teamOvr}</div><div className="eyebrow">OVR</div></div>}
          <div><div className="stat-num text-xl">{squad.length}</div><div className="eyebrow">игроков</div></div>
        </div>
        <div className="w-full flex gap-3">
          {isOwn && <Link href="/dashboard" className="btn btn-secondary btn-sm"><Settings size={15} /> Управлять клубом</Link>}
          {canChallenge && (sent
            ? <span className="inline-flex items-center gap-1.5 text-sm text-[var(--accent)] font-medium"><CheckCircle2 size={15} /> Вызов отправлен</span>
            : <form action={sendChallenge}><input type="hidden" name="targetClubId" value={club.id} /><button className="btn btn-primary btn-sm"><Swords size={15} /> Вызвать на матч</button></form>
          )}
          {pts != null && <span className="text-xs text-[var(--text-muted)] self-center ml-auto tabular">{pts} очк · {played} игр</span>}
        </div>
      </div>

      {/* Состав (read-only) */}
      <h3 className="mb-2">Состав</h3>
      {squad.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)] py-4">В клубе пока нет игроков.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] text-left">
                <th className="eyebrow font-semibold py-2.5 px-2">Игрок</th>
                <th className="eyebrow font-semibold py-2.5 px-2 text-center">Поз</th>
                <th className="eyebrow font-semibold py-2.5 px-2 text-center">Возр</th>
                <th className="eyebrow font-semibold py-2.5 px-2 text-center">OVR</th>
                <th className="eyebrow font-semibold py-2.5 px-2 text-right">Стоимость</th>
              </tr>
            </thead>
            <tbody>
              {squad.map((p) => (
                <tr key={p.id} className="border-b border-[var(--border)]">
                  <td className="py-2.5 px-2">
                    <span className="inline-flex items-center gap-2.5">
                      <PlayerAvatar player={p} size="sm" />
                      <span className="font-medium">{p.first_name} {p.last_name}</span>
                    </span>
                  </td>
                  <td className="py-2.5 px-2 text-center text-[var(--text-secondary)]">{p.primary_position ?? p.position}</td>
                  <td className="py-2.5 px-2 text-center text-[var(--text-secondary)] tabular">{p.age}</td>
                  <td className="py-2.5 px-2 text-center stat-num tabular">{p.ovr}</td>
                  <td className="py-2.5 px-2 text-right tabular text-[var(--text-muted)]">{money(p.market_value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-[var(--text-muted)] mt-4">Профиль только для чтения. Состав, тактика и бюджет чужого клуба менять нельзя.</p>
    </div>
  );
}
