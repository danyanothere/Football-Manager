'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export async function signIn(formData: FormData) {
  const email = String(formData.get('email'));
  const password = String(formData.get('password'));
  const supabase = await createClient();

  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) redirect('/login?error=' + encodeURIComponent(error.message));

  revalidatePath('/', 'layout');
  redirect('/dashboard/overview');
}

export async function signUp(formData: FormData) {
  const email = String(formData.get('email'));
  const password = String(formData.get('password'));
  const username = String(formData.get('username'));
  const supabase = await createClient();

  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) redirect('/login?error=' + encodeURIComponent(error.message));

  // Создаём профиль (если сессия уже активна — при выключенном email-подтверждении)
  if (data.user) {
    await supabase.from('profiles').insert({ id: data.user.id, username });
  }

  revalidatePath('/', 'layout');
  redirect('/dashboard/overview');
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath('/', 'layout');
  redirect('/login');
}
