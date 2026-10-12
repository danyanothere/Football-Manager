import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { sweepAbandonedMatches } from '@/lib/game/backgroundSweep';
import { createClient } from '@/lib/supabase/server';
import { getAdminUser } from '@/lib/game/finance';
import { getCurrentUser } from '@/lib/auth';
import Sidebar from '@/components/Sidebar';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const supabase = await createClient();

  // Три независимых запроса — параллельно (раньше шли последовательно).
  const [{ data: club }, admin, { count: unreadCount }] = await Promise.all([
    supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle(),
    getAdminUser(user),
    supabase.from('notifications').select('id', { count: 'exact', head: true })
      .eq('user_id', user.id).is('read_at', null),
  ]);
  const isAdmin = !!admin;

  // После отправки страницы: доиграть брошенные LIVE-матчи (cron на Hobby — раз в сутки).
  after(sweepAbandonedMatches);

  return (
    <div className="flex min-h-screen">
      <Sidebar club={club ?? null} isAdmin={isAdmin} userId={user.id} unreadCount={unreadCount ?? 0} />
      <main className="flex-1 min-w-0">{children}</main>
    </div>
  );
}
