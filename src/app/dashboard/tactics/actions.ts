'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import type { PositionType } from '@/lib/game/types';

// Какая роль (GK/DEF/MID/FWD) нужна для каждого слота схемы —
// чтобы при смене схемы расставить игроков по подходящим позициям.
const SLOT_POSITION: Record<string, PositionType> = {
  GK: 'GK',
  LB: 'DEF', LCB: 'DEF', CB: 'DEF', RCB: 'DEF', RB: 'DEF', LWB: 'DEF', RWB: 'DEF',
  CDM: 'MID', LCM: 'MID', CM: 'MID', RCM: 'MID', CAM: 'MID', LM: 'MID', RM: 'MID',
  LW: 'FWD', RW: 'FWD', LST: 'FWD', ST: 'FWD', RST: 'FWD', CF: 'FWD',
};

type FormationSlot = { slot: string; x: number; y: number; pos?: PositionType };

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

  // При смене схемы — переназначаем слоты основе по позициям
  if (formationChanged) {
    const { data: formation } = await supabase
      .from('formations').select('slots').eq('id', formationId).single();
    const { data: players } = await supabase
      .from('players').select('id, position').eq('club_id', club.id);
    const { data: lineup } = await supabase
      .from('lineup_slots').select('id, player_id, is_starter').eq('club_id', club.id);

    if (formation && players && lineup) {
      const posById = new Map(players.map((p) => [p.id, p.position as PositionType]));
      const slots = (formation.slots as FormationSlot[]);
      const starters = lineup.filter((l) => l.is_starter);
      const usedPlayer = new Set<string>();
      const updates: { id: string; slot: string | null }[] = [];

      // Для каждого слота новой схемы берём стартера подходящей позиции
      for (const s of slots) {
        const need = s.pos ?? SLOT_POSITION[s.slot];
        const cand = starters.find(
          (l) => !usedPlayer.has(l.player_id) && posById.get(l.player_id) === need
        ) ?? starters.find((l) => !usedPlayer.has(l.player_id)); // запасной вариант
        if (cand) {
          usedPlayer.add(cand.player_id);
          updates.push({ id: cand.id, slot: s.slot });
        }
      }
      for (const u of updates) {
        await supabase.from('lineup_slots').update({ slot: u.slot }).eq('id', u.id);
      }
    }
  }

  revalidatePath('/dashboard/tactics');
  return { ok: true };
}
