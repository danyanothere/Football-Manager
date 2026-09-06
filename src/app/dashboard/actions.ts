'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { generateSquad } from '@/lib/game/generate';

// Создать клуб + сгенерировать состав + тактику + стартовую расстановку.
export async function createClub(formData: FormData) {
  const name = String(formData.get('name')).trim();
  const short = String(formData.get('short_name')).trim().toUpperCase().slice(0, 4);
  const primary = String(formData.get('primary_color') || '#e8eef2');
  const secondary = String(formData.get('secondary_color') || '#d7263d');

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  // Профиль на случай, если его нет (email-подтверждение и т.п.)
  await supabase.from('profiles').upsert({ id: user.id, username: name }, { onConflict: 'id' });

  // 1. Клуб
  const { data: club, error: clubErr } = await supabase
    .from('clubs')
    .insert({ owner_id: user.id, name, short_name: short, primary_color: primary, secondary_color: secondary })
    .select()
    .single();
  if (clubErr || !club) redirect('/dashboard?error=' + encodeURIComponent(clubErr?.message ?? 'club'));

  // 2. Состав
  const squad = generateSquad().map((p) => ({ ...p, club_id: club.id }));
  const { data: players, error: playersErr } = await supabase
    .from('players')
    .insert(squad)
    .select();
  if (playersErr || !players) redirect('/dashboard?error=' + encodeURIComponent(playersErr?.message ?? 'players'));

  // 3. Тактика по умолчанию: 4-4-2, владение мячом
  await supabase.from('tactics').insert({ club_id: club.id, formation_id: '4-4-2', style: 'possession' });

  // 4. Стартовая расстановка: 11 в основу по схеме 4-4-2, остальные на скамейку.
  const starterSlots = ['GK', 'RB', 'RCB', 'LCB', 'LB', 'RM', 'RCM', 'LCM', 'LM', 'RST', 'LST'];
  const byPos = {
    GK: players.filter((p) => p.position === 'GK'),
    DEF: players.filter((p) => p.position === 'DEF'),
    MID: players.filter((p) => p.position === 'MID'),
    FWD: players.filter((p) => p.position === 'FWD'),
  };
  const slotPos: Record<string, keyof typeof byPos> = {
    GK: 'GK', RB: 'DEF', RCB: 'DEF', LCB: 'DEF', LB: 'DEF',
    RM: 'MID', RCM: 'MID', LCM: 'MID', LM: 'MID', RST: 'FWD', LST: 'FWD',
  };
  const used = new Set<string>();
  const lineup: { club_id: string; player_id: string; slot: string | null; is_starter: boolean; order_no: number }[] = [];

  for (const slot of starterSlots) {
    const pool = byPos[slotPos[slot]];
    const p = pool.find((pl) => !used.has(pl.id));
    if (p) {
      used.add(p.id);
      lineup.push({ club_id: club.id, player_id: p.id, slot, is_starter: true, order_no: 0 });
    }
  }
  let bench = 0;
  for (const p of players) {
    if (!used.has(p.id)) {
      lineup.push({ club_id: club.id, player_id: p.id, slot: null, is_starter: false, order_no: bench++ });
    }
  }
  await supabase.from('lineup_slots').insert(lineup);

  revalidatePath('/dashboard');
  redirect('/dashboard');
}
