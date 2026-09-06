'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { applyTransaction } from '@/lib/game/finance';
import { trainCost } from '@/lib/game/training';

const ATTRS = ['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical', 'goalkeeping'] as const;
type Attr = typeof ATTRS[number];

export async function trainPlayer(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  const playerId = String(formData.get('player_id'));
  const attr = String(formData.get('attribute')) as Attr;
  if (!ATTRS.includes(attr)) redirect('/dashboard/training?error=' + encodeURIComponent('Неверная характеристика'));

  const { data: player } = await supabase.from('players').select('*').eq('id', playerId).eq('club_id', club.id).maybeSingle();
  if (!player) redirect('/dashboard/training?error=' + encodeURIComponent('Это не твой игрок'));

  const current = Number(player[attr]);
  if (current >= 99) redirect('/dashboard/training?error=' + encodeURIComponent('Уже максимум (99)'));

  const cost = trainCost(current);
  if (Number(club.budget) < cost) redirect('/dashboard/training?error=' + encodeURIComponent('Недостаточно средств на тренировку'));

  await supabase.from('players').update({
    [attr]: current + 1,
    market_value: Number(player.market_value) + Math.round(cost * 0.4), // растёт цена
  }).eq('id', playerId);
  await applyTransaction(createAdminClient(), club.id, -cost, 'TRAINING', `Тренировка: ${player.first_name} ${player.last_name}`);

  revalidatePath('/dashboard/training');
}
