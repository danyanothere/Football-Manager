'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { generateFreeAgents } from '@/lib/game/generate';

async function me() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');
  return { club };
}

// Поддерживать наличие свободных агентов на рынке
export async function ensureFreeAgents(min = 24) {
  const admin = createAdminClient();
  const { count } = await admin.from('players').select('id', { count: 'exact', head: true }).is('club_id', null);
  if ((count ?? 0) >= min) return;
  const toMake = min - (count ?? 0);
  await admin.from('players').insert(generateFreeAgents(toMake).map((p) => ({ ...p, club_id: null })));
}

export async function buyPlayer(formData: FormData) {
  const { club } = await me();
  const playerId = String(formData.get('player_id'));
  const admin = createAdminClient();

  const { data: player } = await admin.from('players').select('*').eq('id', playerId).maybeSingle();
  if (!player || player.club_id !== null) redirect('/dashboard/market?error=' + encodeURIComponent('Игрок уже куплен'));

  const price = Number(player!.market_value);
  if (Number(club.budget) < price) redirect('/dashboard/market?error=' + encodeURIComponent('Недостаточно средств'));

  // Не больше 25 игроков в клубе
  const { count } = await admin.from('players').select('id', { count: 'exact', head: true }).eq('club_id', club.id);
  if ((count ?? 0) >= 25) redirect('/dashboard/market?error=' + encodeURIComponent('Состав переполнен (макс. 25)'));

  await admin.from('players').update({ club_id: club.id }).eq('id', playerId);
  await admin.from('clubs').update({ budget: Number(club.budget) - price }).eq('id', club.id);
  // На скамейку
  const { data: bench } = await admin.from('lineup_slots').select('order_no').eq('club_id', club.id).eq('is_starter', false).order('order_no', { ascending: false }).limit(1);
  const nextOrder = (bench?.[0]?.order_no ?? -1) + 1;
  await admin.from('lineup_slots').insert({ club_id: club.id, player_id: playerId, slot: null, is_starter: false, order_no: nextOrder });

  revalidatePath('/dashboard/market');
  revalidatePath('/dashboard');
}

export async function sellPlayer(formData: FormData) {
  const { club } = await me();
  const playerId = String(formData.get('player_id'));
  const admin = createAdminClient();

  const { data: player } = await admin.from('players').select('*').eq('id', playerId).maybeSingle();
  if (!player || player.club_id !== club.id) redirect('/dashboard/market?error=' + encodeURIComponent('Это не твой игрок'));

  // Нельзя опускаться ниже 11 игроков
  const { count } = await admin.from('players').select('id', { count: 'exact', head: true }).eq('club_id', club.id);
  if ((count ?? 0) <= 11) redirect('/dashboard/market?error=' + encodeURIComponent('Нужно минимум 11 игроков'));

  const sale = Math.round(Number(player!.market_value) * 0.9); // 90% от стоимости
  await admin.from('lineup_slots').delete().eq('club_id', club.id).eq('player_id', playerId);
  await admin.from('players').update({ club_id: null }).eq('id', playerId);
  await admin.from('clubs').update({ budget: Number(club.budget) + sale }).eq('id', club.id);

  revalidatePath('/dashboard/market');
  revalidatePath('/dashboard');
}
