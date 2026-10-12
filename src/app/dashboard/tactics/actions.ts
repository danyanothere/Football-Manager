'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { coerceSlot } from '@/lib/game/positions';
import type { PositionType } from '@/lib/game/types';

// Объединённое сохранение: состав (основа+запас+слоты) + тактика — за один вызов.
export async function saveTeam(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) return { error: 'Не авторизован' };
  const { data: club } = await supabase.from('clubs').select('id').eq('owner_id', user.id).maybeSingle();
  if (!club) return { error: 'Нет клуба' };

  const formationId = String(formData.get('formation_id'));
  const style = String(formData.get('style'));
  const defensive_line = Number(formData.get('defensive_line'));
  const tempo = Number(formData.get('tempo'));
  const aggression = Number(formData.get('aggression'));
  let custom_positions: Record<string, { x: number; y: number }> = {};
  let assignment: Record<string, string> = {}; // slot -> player_id
  let bench: string[] = [];
  try { custom_positions = JSON.parse(String(formData.get('custom_positions') ?? '{}')); } catch {}
  try { assignment = JSON.parse(String(formData.get('assignment') ?? '{}')); } catch {}
  try { bench = JSON.parse(String(formData.get('bench') ?? '[]')); } catch {}

  const starterIds = Object.values(assignment);
  // Валидация
  if (starterIds.length !== 11) return { error: `В основе ${starterIds.length} из 11 игроков.` };
  if (new Set(starterIds).size !== 11) return { error: 'Игрок задублирован в составе.' };

  // Игроки клуба (через admin — надёжно, но проверяем принадлежность)
  const admin = createAdminClient();
  const { data: players } = await admin.from('players')
    .select('id, position, is_injured, club_id').eq('club_id', club.id);
  const byId = new Map((players ?? []).map((p) => [p.id, p]));
  const starterSet = new Set(starterIds);
  for (const pid of starterIds) {
    if (!byId.has(pid)) return { error: 'Игрок не принадлежит клубу.' };
  }
  // Скамейка: только реальные игроки клуба и НЕ из основы (иначе дубль по unique)
  const benchClean = [...new Set(bench)].filter((id) => byId.has(id) && !starterSet.has(id));

  // Вратарь на слоте GK обязателен и должен быть настоящим GK
  const gkId = assignment['GK'];
  if (!gkId || byId.get(gkId)?.position !== 'GK') return { error: 'Поставьте настоящего вратаря на позицию GK.' };
  // Травмированные не выходят в старте
  const injured = starterIds.filter((id) => byId.get(id)?.is_injured);
  if (injured.length) return { error: 'В основе есть травмированные игроки — замените их.' };

  // Пересобираем расстановку и тактику. (delete+insert; порядок важен.)
  const rows: { club_id: string; player_id: string; slot: string | null; is_starter: boolean; order_no: number }[] = [];
  for (const [slot, pid] of Object.entries(assignment)) {
    const grp = (byId.get(pid)?.position ?? 'MID') as PositionType;
    rows.push({ club_id: club.id, player_id: pid, slot: coerceSlot(slot, grp), is_starter: true, order_no: 0 });
  }
  benchClean.forEach((pid, i) => rows.push({ club_id: club.id, player_id: pid, slot: null, is_starter: false, order_no: i }));

  const del = await admin.from('lineup_slots').delete().eq('club_id', club.id);
  if (del.error) { console.error('saveTeam delete error', del.error); return { error: `Не удалось очистить состав: ${del.error.message}` }; }
  const { error: insErr } = await admin.from('lineup_slots').insert(rows);
  if (insErr) { console.error('saveTeam insert error', insErr, rows); return { error: `Не удалось сохранить состав: ${insErr.message}` }; }

  const base = { club_id: club.id, formation_id: formationId, style, defensive_line, tempo, aggression, updated_at: new Date().toISOString() };
  const { error: upErr } = await admin.from('tactics').upsert({ ...base, custom_positions }, { onConflict: 'club_id' });
  if (upErr) await admin.from('tactics').upsert(base, { onConflict: 'club_id' });

  revalidatePath('/dashboard/tactics');
  revalidatePath('/dashboard');
  return { ok: true };
}

export async function saveTactics(formData: FormData) {
  const supabase = await createClient();
  const user = await getCurrentUser();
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
