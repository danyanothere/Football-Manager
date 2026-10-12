import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { PageHeader, ClubBadge } from '@/components/ui';
import { respondChallenge } from './actions';
import { Swords, Check, X } from 'lucide-react';

const Crest = ClubBadge;
type Club = { id: string; name: string; short_name: string; primary_color: string; secondary_color: string };

export default async function ChallengesPage() {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('id').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  const sel = 'id, status, fixture_id, created_at, sender:sender_club_id(id, name, short_name, primary_color, secondary_color), recipient:recipient_club_id(id, name, short_name, primary_color, secondary_color)';
  const [{ data: incoming }, { data: sent }] = await Promise.all([
    supabase.from('match_challenges').select(sel).eq('recipient_club_id', club.id).eq('status', 'PENDING').order('created_at', { ascending: false }),
    supabase.from('match_challenges').select(sel).eq('sender_club_id', club.id).order('created_at', { ascending: false }).limit(10),
  ]);

  const statusLabel: Record<string, string> = { PENDING: 'Ожидает', ACCEPTED: 'Принят', DECLINED: 'Отклонён', EXPIRED: 'Истёк' };

  return (
    <div className="app-content max-w-[720px]">
      <PageHeader title="Вызовы" subtitle="Товарищеские матчи с другими менеджерами" />

      <h3 className="mb-2 flex items-center gap-2"><Swords size={16} className="text-[var(--accent)]" /> Входящие</h3>
      {(!incoming || incoming.length === 0) ? (
        <p className="text-sm text-[var(--text-muted)] py-4">Нет входящих вызовов.</p>
      ) : (
        <div className="space-y-2 mb-8">
          {incoming.map((c) => {
            const s = c.sender as unknown as Club;
            return (
              <div key={c.id} className="flex items-center gap-3 py-3 px-3 rounded-[var(--radius)] border border-[var(--border)]">
                <Crest short={s.short_name} primary={s.primary_color} secondary={s.secondary_color} size={34} />
                <span className="flex-1 min-w-0"><span className="font-medium truncate">{s.name}</span><span className="block text-xs text-[var(--text-muted)]">вызывает на товарищеский</span></span>
                <form action={respondChallenge}>
                  <input type="hidden" name="id" value={c.id} /><input type="hidden" name="accept" value="1" />
                  <button className="btn btn-primary btn-sm"><Check size={15} /> Принять</button>
                </form>
                <form action={respondChallenge}>
                  <input type="hidden" name="id" value={c.id} /><input type="hidden" name="accept" value="0" />
                  <button className="btn btn-ghost btn-sm"><X size={15} /></button>
                </form>
              </div>
            );
          })}
        </div>
      )}

      <h3 className="mb-2">Отправленные</h3>
      {(!sent || sent.length === 0) ? (
        <p className="text-sm text-[var(--text-muted)] py-4">Вы ещё никого не вызывали. Откройте профиль клуба и нажмите «Вызвать на матч».</p>
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {sent.map((c) => {
            const r = c.recipient as unknown as Club;
            return (
              <div key={c.id} className="flex items-center gap-3 py-3 px-2">
                <Crest short={r.short_name} primary={r.primary_color} secondary={r.secondary_color} size={28} />
                <span className="flex-1 min-w-0 font-medium truncate">{r.name}</span>
                {c.fixture_id && c.status === 'ACCEPTED'
                  ? <Link href={`/dashboard/match/${c.fixture_id}`} className="text-xs text-[var(--accent)]">Смотреть матч →</Link>
                  : <span className="text-xs text-[var(--text-muted)]">{statusLabel[c.status] ?? c.status}</span>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
