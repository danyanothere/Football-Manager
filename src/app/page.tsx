import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';

export default async function Home() {
  const supabase = await createClient();
  const user = await getCurrentUser();
  redirect(user ? '/dashboard/overview' : '/login');
}
