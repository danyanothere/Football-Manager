'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { applyTransaction } from '@/lib/game/finance';
import { trainCost } from '@/lib/game/training';
import { playerPrice } from '@/lib/game/economy';
import { overall, type Player } from '@/lib/game/types';
import { FITNESS_TRAINING_COST, FITNESS_TRAIN_MIN } from '@/lib/game/config';

const ATTRS = ['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical', 'goalkeeping'] as const;
type Attr = typeof ATTRS[number];
const err = (m: string) => redirect('/dashboard/training?error=' + encodeURIComponent(m));

export async function trainPlayer(formData: FormData) {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  const playerId = String(formData.get('player_id'));
  const attr = String(formData.get('attribute')) as Attr;
  if (!ATTRS.includes(attr)) err('Неверная характеристика');

  const { data: player } = await supabase.from('players').select('*').eq('id', playerId).eq('club_id', club.id).maybeSingle();
  if (!player) err('Это не твой игрок');

  // Ограничения состояния
  if (player!.is_injured) err('Игрок травмирован — тренировать нельзя');
  const fitness = Number(player!.fitness ?? 100);
  if (fitness < FITNESS_TRAIN_MIN) err(`Игрок слишком устал (fitness ${fitness}%) — сначала восстановление`);

  // Лимит: одна тренировка за раунд (раунд = число сыгранных клубом матчей + 1)
  const { count } = await supabase.from('fixtures').select('id', { count: 'exact', head: true })
    .or(`home_club_id.eq.${club.id},away_club_id.eq.${club.id}`).eq('status', 'finished');
  const currentRound = (count ?? 0) + 1;
  if (Number(player!.last_trained_round ?? 0) >= currentRound) err('Этот игрок уже тренировался — сыграй матч, чтобы обновить лимит');

  const current = Number(player![attr]);
  if (current >= 99) err('Уже максимум (99)');

  const cost = trainCost(current);
  if (Number(club.budget) < cost) err('Недостаточно средств на тренировку');

  // Новая рыночная цена — через каноническую формулу (без арбитража)
  const updated = { ...(player as Player), [attr]: current + 1 };
  const newValue = playerPrice(overall(updated), player!.age);

  const full = {
    [attr]: current + 1,
    market_value: newValue,
    fitness: Math.max(0, fitness - FITNESS_TRAINING_COST),
    last_trained_round: currentRound,
  };
  const upd = await supabase.from('players').update(full).eq('id', playerId);
  if (upd.error) {
    // до применения миграции 0010 — без полей состояния
    await supabase.from('players').update({ [attr]: current + 1, market_value: newValue }).eq('id', playerId);
  }
  await applyTransaction(createAdminClient(), club.id, -cost, 'TRAINING', `Тренировка: ${player!.first_name} ${player!.last_name}`);

  revalidatePath('/dashboard/training');
}
