// Серверный модуль: submission = зафиксированное решение менеджера на матч.
// Снимок состава + тактики. Матч симулируется ИМЕННО по snapshot, чтобы
// правки после «Готов» не меняли уже поданный матч.
import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { ensureLineup } from './league';
import { notifyClubOwner } from './notifications';

type Admin = ReturnType<typeof createAdminClient>;

export type SubmissionSnapshot = {
  formation_id: string | null;
  tactics: { style: string; defensive_line: number; tempo: number; aggression: number };
  starters: { player_id: string; slot: string | null }[];
  bench: string[];
  sub_rules: unknown[];
};

// Снять текущий состав/тактику клуба в снимок (для человека и для бота).
async function snapshotLineup(admin: Admin, clubId: string): Promise<SubmissionSnapshot> {
  const [{ data: tactics }, { data: lineup }, { data: rules }] = await Promise.all([
    admin.from('tactics').select('formation_id, style, defensive_line, tempo, aggression').eq('club_id', clubId).maybeSingle(),
    admin.from('lineup_slots').select('slot, is_starter, order_no, players(id)').eq('club_id', clubId),
    admin.from('sub_rules').select('priority, condition, minute, out_player_id, in_player_id, out_position').eq('club_id', clubId).eq('is_active', true),
  ]);
  const rows = (lineup ?? []) as unknown as { slot: string | null; is_starter: boolean; order_no: number; players: { id: string } }[];
  const starters = rows.filter((r) => r.is_starter).map((r) => ({ player_id: r.players.id, slot: r.slot }));
  const bench = rows.filter((r) => !r.is_starter).sort((a, b) => a.order_no - b.order_no).map((r) => r.players.id);
  return {
    formation_id: tactics?.formation_id ?? null,
    tactics: {
      style: tactics?.style ?? 'possession',
      defensive_line: tactics?.defensive_line ?? 50,
      tempo: tactics?.tempo ?? 50,
      aggression: tactics?.aggression ?? 50,
    },
    starters, bench, sub_rules: rules ?? [],
  };
}

// Валидация стартового состава человека перед фиксацией.
export async function validateLineup(admin: Admin, clubId: string): Promise<string[]> {
  const { data: lineup } = await admin
    .from('lineup_slots')
    .select('slot, is_starter, players(id, position, is_injured)')
    .eq('club_id', clubId).eq('is_starter', true);
  const rows = (lineup ?? []) as unknown as { slot: string | null; players: { id: string; position: string; is_injured?: boolean } }[];
  const errors: string[] = [];
  if (rows.length !== 11) errors.push(`В стартовом составе ${rows.length} игроков вместо 11.`);
  if (!rows.some((r) => r.players?.position === 'GK')) errors.push('Нет вратаря в стартовом составе.');
  const injured = rows.filter((r) => r.players?.is_injured).map((r) => r.players.id);
  if (injured.length) errors.push('В основе есть травмированные игроки.');
  const ids = rows.map((r) => r.players?.id);
  if (new Set(ids).size !== ids.length) errors.push('Игрок задублирован в составе.');
  return errors;
}

// Человек подтверждает состав на конкретный матч.
export async function submitHumanLineup(
  admin: Admin, fixtureId: string, clubId: string, userId: string,
): Promise<{ ok: boolean; errors?: string[] }> {
  // Матч и участие клуба
  const { data: fx } = await admin.from('fixtures')
    .select('id, home_club_id, away_club_id, lifecycle, season_id, round, kind').eq('id', fixtureId).maybeSingle();
  if (!fx) return { ok: false, errors: ['Матч не найден.'] };
  const side = fx.home_club_id === clubId ? 'home' : fx.away_club_id === clubId ? 'away' : null;
  if (!side) return { ok: false, errors: ['Ваш клуб не участвует в этом матче.'] };
  if (['simulating', 'simulated_hidden', 'published', 'cancelled'].includes(fx.lifecycle))
    return { ok: false, errors: ['Матч уже нельзя изменить.'] };

  const errors = await validateLineup(admin, clubId);
  if (errors.length) return { ok: false, errors };

  const snap = await snapshotLineup(admin, clubId);
  await admin.from('fixture_submissions').upsert({
    fixture_id: fixtureId, club_id: clubId, user_id: userId, is_bot: false, auto: false,
    formation_id: snap.formation_id, tactics: snap.tactics,
    starters: snap.starters, bench: snap.bench, sub_rules: snap.sub_rules,
    submitted_at: new Date().toISOString(),
  }, { onConflict: 'fixture_id,club_id' });

  await admin.from('fixtures').update({ [`${side}_ready_at`]: new Date().toISOString() }).eq('id', fixtureId);

  // Уведомить соперника-человека, что мы готовы
  const oppId = side === 'home' ? fx.away_club_id : fx.home_club_id;
  const { data: me } = await admin.from('clubs').select('name').eq('id', clubId).maybeSingle();
  await notifyClubOwner(admin, oppId, 'OPPONENT_READY', 'Соперник готов к матчу',
    `${me?.name ?? 'Соперник'} подтвердил состав. Подтвердите свой, чтобы сыграть.`, '/dashboard/match');

  return { ok: true };
}

// Автоматическая submission (бот или дедлайн-фолбэк человека).
export async function ensureAutoSubmission(admin: Admin, fixtureId: string, clubId: string, isBot: boolean) {
  const { data: existing } = await admin.from('fixture_submissions')
    .select('id').eq('fixture_id', fixtureId).eq('club_id', clubId).maybeSingle();
  if (existing) return;
  await ensureLineup(admin, clubId); // гарантируем валидный XI + вратаря
  const snap = await snapshotLineup(admin, clubId);
  const { data: club } = await admin.from('clubs').select('owner_id').eq('id', clubId).maybeSingle();
  await admin.from('fixture_submissions').insert({
    fixture_id: fixtureId, club_id: clubId, user_id: isBot ? null : club?.owner_id ?? null,
    is_bot: isBot, auto: true,
    formation_id: snap.formation_id, tactics: snap.tactics,
    starters: snap.starters, bench: snap.bench, sub_rules: snap.sub_rules,
  });
}
