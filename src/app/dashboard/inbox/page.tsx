import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { PageHeader } from '@/components/ui';
import { openNotification, markAllRead } from './actions';
import { Swords, CheckCircle2, Play, Trophy, HeartPulse, Activity, Dumbbell, Wallet, Bell, type LucideIcon } from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  MATCH_UPCOMING: Swords, OPPONENT_READY: CheckCircle2, MATCH_READY: Play, MATCH_RESULT: Trophy,
  PLAYER_INJURED: HeartPulse, PLAYER_RECOVERED: Activity, TRAINING_COMPLETE: Dumbbell,
  FINANCE: Wallet, SEASON_REWARD: Trophy,
};

function ago(iso: string): string {
  const s = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (s < 60) return 'только что';
  const m = Math.floor(s / 60); if (m < 60) return `${m} мин назад`;
  const h = Math.floor(m / 60); if (h < 24) return `${h} ч назад`;
  const d = Math.floor(h / 24); return `${d} дн назад`;
}

export default async function InboxPage() {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const { data: rows } = await supabase.from('notifications')
    .select('id, type, title, body, href, read_at, created_at')
    .eq('user_id', user.id).order('created_at', { ascending: false }).limit(50);
  const items = rows ?? [];
  const unread = items.filter((n) => !n.read_at).length;

  return (
    <div className="app-content max-w-[720px]">
      <div className="flex items-start justify-between gap-4">
        <PageHeader title="Входящие" subtitle={unread ? `${unread} непрочитанных` : 'Все прочитаны'} />
        {unread > 0 && <form action={markAllRead} className="pt-1"><button className="btn btn-ghost btn-sm">Прочитать все</button></form>}
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-16 text-center text-[var(--text-muted)]">
          <Bell size={28} className="opacity-50" />
          <p className="text-sm">Пока нет уведомлений.</p>
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {items.map((n) => {
            const Icon = ICONS[n.type] ?? Bell;
            const isUnread = !n.read_at;
            return (
              <form key={n.id} action={openNotification}>
                <input type="hidden" name="id" value={n.id} />
                <input type="hidden" name="href" value={n.href ?? '/dashboard/inbox'} />
                <button type="submit" className="w-full text-left data-row flex items-start gap-3 py-3.5 px-2 rounded-lg">
                  <span className="mt-0.5 grid place-items-center w-8 h-8 rounded-full shrink-0"
                    style={{ background: isUnread ? 'var(--accent-soft)' : 'var(--surface-2)', color: isUnread ? 'var(--accent)' : 'var(--text-muted)' }}>
                    <Icon size={15} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm ${isUnread ? 'font-semibold text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}>{n.title}</span>
                    {n.body && <span className="block text-xs text-[var(--text-muted)] mt-0.5 truncate">{n.body}</span>}
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-[var(--text-muted)] tabular whitespace-nowrap">{ago(n.created_at)}</span>
                    {isUnread && <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />}
                  </span>
                </button>
              </form>
            );
          })}
        </div>
      )}
    </div>
  );
}
