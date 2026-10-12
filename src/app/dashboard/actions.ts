'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { claimRealSquad } from '@/lib/game/league';
import { applyTransaction } from '@/lib/game/finance';
import { STARTING_BUDGET } from '@/lib/game/economy';

// Создать клуб + набрать состав из НАСТОЯЩИХ игроков + тактика + расстановка.
export async function createClub(formData: FormData) {
  const name = String(formData.get('name')).trim();
  const short = String(formData.get('short_name')).trim().toUpperCase().slice(0, 4);
  const primary = String(formData.get('primary_color') || '#e8eef2');
  const secondary = String(formData.get('secondary_color') || '#d7263d');
  const badge_shape = String(formData.get('badge_shape') || 'shield');
  const badge_style = String(formData.get('badge_style') || 'split');

  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  await supabase.from('profiles').upsert({ id: user.id, username: name }, { onConflict: 'id' });

  // Пытаемся сохранить с полями эмблемы; если колонок ещё нет — без них
  const base = { owner_id: user.id, name, short_name: short, primary_color: primary, secondary_color: secondary, budget: 0 };
  let club: { id: string } | null = null;
  const withBadge = await supabase.from('clubs').insert({ ...base, badge_shape, badge_style }).select('id').single();
  if (withBadge.error) {
    const plain = await supabase.from('clubs').insert(base).select('id').single();
    if (plain.error || !plain.data) redirect('/dashboard?error=' + encodeURIComponent(plain.error?.message ?? 'club'));
    club = plain.data;
  } else club = withBadge.data;

  await supabase.from('tactics').insert({ club_id: club!.id, formation_id: '4-4-2', style: 'possession' });

  // Стартовый бюджет через ledger + скромный состав из реальных игроков
  const admin = createAdminClient();
  await applyTransaction(admin, club!.id, STARTING_BUDGET, 'STARTING_BUDGET', 'Стартовый бюджет');
  await claimRealSquad(admin, club!.id);

  revalidatePath('/dashboard');
  redirect('/dashboard/welcome');
}
