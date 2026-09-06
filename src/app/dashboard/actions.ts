'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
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

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  await supabase.from('profiles').upsert({ id: user.id, username: name }, { onConflict: 'id' });

  const { data: club, error: clubErr } = await supabase
    .from('clubs')
    .insert({ owner_id: user.id, name, short_name: short, primary_color: primary, secondary_color: secondary, budget: 0 })
    .select()
    .single();
  if (clubErr || !club) redirect('/dashboard?error=' + encodeURIComponent(clubErr?.message ?? 'club'));

  await supabase.from('tactics').insert({ club_id: club.id, formation_id: '4-4-2', style: 'possession' });

  // Стартовый бюджет через ledger + состав из реальных свободных агентов
  const admin = createAdminClient();
  await applyTransaction(admin, club.id, STARTING_BUDGET, 'STARTING_BUDGET', 'Стартовый бюджет');
  await claimRealSquad(admin, club.id);

  revalidatePath('/dashboard');
  redirect('/dashboard');
}
