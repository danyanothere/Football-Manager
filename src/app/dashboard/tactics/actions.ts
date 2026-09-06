'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';

export async function saveTactics(formData: FormData) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'not authenticated' };

  const { data: club } = await supabase
    .from('clubs').select('id').eq('owner_id', user.id).maybeSingle();
  if (!club) return { error: 'no club' };

  const formationId = String(formData.get('formation_id'));
  const style = String(formData.get('style'));
  const defensive_line = Number(formData.get('defensive_line'));
  const tempo = Number(formData.get('tempo'));
  const aggression = Number(formData.get('aggression'));
  let custom_positions: Record<string, { x: number; y: number }> = {};
  try { custom_positions = JSON.parse(String(formData.get('custom_positions') ?? '{}')); } catch {}

  // Текущая схема — если поменялась, пересобираем расстановку основы
  const { data: currentTactics } = await supabase
    .from('tactics').select('formation_id').eq('club_id', club.id).maybeSingle();
  const formationChanged = currentTactics?.formation_id !== formationId;

  // Сохраняем тактику (с откатом, если колонка custom_positions ещё не создана)
  const base = {
    club_id: club.id, formation_id: formationId, style,
    defensive_line, tempo, aggression, updated_at: new Date().toISOString(),
  };
  const { error: upErr } = await supabase.from('tactics').upsert({ ...base, custom_positions }, { onConflict: 'club_id' });
  if (upErr) {
    await supabase.from('tactics').upsert(base, { onConflict: 'club_id' });
  }

  // Слоты основы переназначать не нужно: игроки расставляются на поле
  // по своим позициям под выбранную схему (см. TacticsBoard / снимок матча).
  void formationChanged;

  revalidatePath('/dashboard/tactics');
  return { ok: true };
}
