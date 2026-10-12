'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';

// Открыть уведомление: отметить прочитанным и перейти по ссылке.
export async function openNotification(formData: FormData) {
  const id = String(formData.get('id') ?? '');
  const href = String(formData.get('href') ?? '/dashboard/inbox');
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (id) await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id).eq('user_id', user.id);
  redirect(href || '/dashboard/inbox');
}

// Отметить все прочитанными.
export async function markAllRead() {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', user.id).is('read_at', null);
  revalidatePath('/dashboard/inbox');
  revalidatePath('/dashboard', 'layout');
}
