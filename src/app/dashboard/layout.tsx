import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getAdminUser } from '@/lib/game/finance';
import Sidebar from '@/components/Sidebar';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: club } = await supabase
    .from('clubs')
    .select('*')
    .eq('owner_id', user.id)
    .maybeSingle();

  const isAdmin = !!(await getAdminUser());

  const { count: unreadCount } = await supabase
    .from('notifications').select('id', { count: 'exact', head: true })
    .eq('user_id', user.id).is('read_at', null);

  return (
    <div className="flex min-h-screen">
      <Sidebar club={club ?? null} isAdmin={isAdmin} userId={user.id} unreadCount={unreadCount ?? 0} />
      <main className="flex-1 min-w-0">{children}</main>
    </div>
  );
}
