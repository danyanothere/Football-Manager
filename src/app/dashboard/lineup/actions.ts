'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';

// Поменять местами игрока основы и запасного (запасной встаёт на слот основного)
export async function swapPlayers(formData: FormData) {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('id').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  const outId = String(formData.get('out_player_id')); // из основы
  const inId = String(formData.get('in_player_id'));   // из запаса

  const { data: rows } = await supabase
    .from('lineup_slots').select('*, players(position, is_injured)').eq('club_id', club.id).in('player_id', [outId, inId]);
  const out = rows?.find((r) => r.player_id === outId);
  const inn = rows?.find((r) => r.player_id === inId);
  if (!out || !inn || !out.is_starter || inn.is_starter) {
    redirect('/dashboard/lineup?error=' + encodeURIComponent('Нужно выбрать одного из основы и одного из запаса'));
  }
  const outP = out.players as unknown as { position: string; is_injured: boolean };
  const inP = inn.players as unknown as { position: string; is_injured: boolean };

  // Травмированного нельзя ставить в основу
  if (inP.is_injured) redirect('/dashboard/lineup?error=' + encodeURIComponent('Игрок травмирован — нельзя ставить в основу'));

  // Нельзя убрать последнего вратаря из основы
  if (outP.position === 'GK' && inP.position !== 'GK') {
    const { data: starters } = await supabase.from('lineup_slots')
      .select('players(position)').eq('club_id', club.id).eq('is_starter', true);
    const gkCount = (starters ?? []).filter((s) => (s.players as unknown as { position: string }).position === 'GK').length;
    if (gkCount <= 1) redirect('/dashboard/lineup?error=' + encodeURIComponent('В основе должен остаться вратарь'));
  }

  // Запасной занимает слот основного и становится в старт
  await supabase.from('lineup_slots').update({ is_starter: true, slot: out!.slot }).eq('id', inn!.id);
  await supabase.from('lineup_slots').update({ is_starter: false, slot: null, order_no: inn!.order_no }).eq('id', out!.id);

  revalidatePath('/dashboard/lineup');
  revalidatePath('/dashboard/tactics');
}
