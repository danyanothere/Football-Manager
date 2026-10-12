'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';

async function myClubId() {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('id').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');
  return { supabase, clubId: club.id };
}

export async function addRule(formData: FormData) {
  const { supabase, clubId } = await myClubId();

  const condition = String(formData.get('condition'));
  const minuteRaw = formData.get('minute');
  const minute = minuteRaw ? Number(minuteRaw) : null;
  const outMode = String(formData.get('out_mode')); // 'player' | 'position' | 'auto'
  const outPlayer = String(formData.get('out_player_id') || '');
  const outPosition = String(formData.get('out_position') || '');
  const inMode = String(formData.get('in_mode')); // 'player' | 'position'
  const inPlayer = String(formData.get('in_player_id') || '');
  const priority = Number(formData.get('priority') || 0);

  await supabase.from('sub_rules').insert({
    club_id: clubId,
    condition,
    minute: ['losing_after', 'winning_after', 'minute', 'fitness_below'].includes(condition) ? (minute ?? 60) : null,
    out_player_id: outMode === 'player' && outPlayer ? outPlayer : null,
    out_position: outMode === 'position' && outPosition ? outPosition : (outMode === 'auto' ? null : (outPosition || null)),
    in_player_id: inMode === 'player' && inPlayer ? inPlayer : null,
    priority,
    is_active: true,
  });

  revalidatePath('/dashboard/rules');
}

export async function deleteRule(formData: FormData) {
  const { supabase, clubId } = await myClubId();
  const id = String(formData.get('id'));
  await supabase.from('sub_rules').delete().eq('id', id).eq('club_id', clubId);
  revalidatePath('/dashboard/rules');
}

export async function toggleRule(formData: FormData) {
  const { supabase, clubId } = await myClubId();
  const id = String(formData.get('id'));
  const active = String(formData.get('is_active')) === 'true';
  await supabase.from('sub_rules').update({ is_active: !active }).eq('id', id).eq('club_id', clubId);
  revalidatePath('/dashboard/rules');
}
