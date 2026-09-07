'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { revalidatePath } from 'next/cache';
import { ensureSeason, createBotClub, generateSchedule } from '@/lib/game/league';
import { ensureAutoSubmission, submitHumanLineup } from '@/lib/game/submissions';
import { resolveFixture, recordView } from '@/lib/game/orchestrator';
import { applyTransaction } from '@/lib/game/finance';
import { SEASON_SPONSOR_REWARD } from '@/lib/game/economy';
import { LC } from '@/lib/game/lifecycle';

async function requireClub() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('id').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');
  return { user, clubId: club.id };
}

// Подтвердить состав на конкретный матч (только свой клуб/своя фикстура).
export async function submitLineup(formData: FormData) {
  const fixtureId = String(formData.get('fixtureId') ?? '');
  if (!fixtureId) redirect('/dashboard/match');
  const { user, clubId } = await requireClub();
  const admin = createAdminClient();

  const res = await submitHumanLineup(admin, fixtureId, clubId, user.id);
  if (!res.ok) redirect('/dashboard/match?err=lineup');

  // Разрешаем ТОЛЬКО эту фикстуру (не чужие матчи)
  const lifecycle = await resolveFixture(admin, fixtureId);
  revalidatePath('/dashboard/match');
  revalidatePath('/dashboard');

  // Матч рассчитан (соперник тоже готов / бот) → к просмотру. Иначе ждём соперника.
  if (lifecycle === LC.HIDDEN || lifecycle === LC.PUBLISHED) redirect(`/dashboard/match/${fixtureId}`);
  redirect('/dashboard/match?waiting=1');
}

async function recordAndReport(fixtureId: string, mode: 'complete' | 'skip') {
  const { user } = await requireClub();
  const admin = createAdminClient();
  await recordView(admin, fixtureId, user.id, mode);
  revalidatePath('/dashboard/match');
  revalidatePath('/dashboard');
  // Всегда ведём в отчёт этого матча (если опубликован); диспетчер разберётся.
  redirect(`/dashboard/match/${fixtureId}/report`);
}

// Досмотрел матч → к отчёту.
export async function markViewed(formData: FormData) {
  await recordAndReport(String(formData.get('fixtureId') ?? ''), 'complete');
}

// Пропустить просмотр (без пересимуляции) → к отчёту.
export async function skipMatch(formData: FormData) {
  await recordAndReport(String(formData.get('fixtureId') ?? ''), 'skip');
}

// Явное решение пользователя «Симулировать мгновенно» → сразу отчёт.
export async function instantSimulate(formData: FormData) {
  await recordAndReport(String(formData.get('fixtureId') ?? ''), 'skip');
}

// Быстрый товарищеский матч против бота (единый pipeline: submission → resolve).
export async function playFriendly() {
  const { user, clubId } = await requireClub();
  const admin = createAdminClient();

  let { data: bot } = await admin.from('clubs').select('id').eq('is_bot', true).limit(1).maybeSingle();
  if (!bot) bot = { id: await createBotClub(admin) };
  const seasonId = (await ensureSeason(admin)).id;

  const { data: fixture } = await admin.from('fixtures').insert({
    season_id: seasonId, round: 0, kind: 'friendly',
    home_club_id: clubId, away_club_id: bot.id,
    scheduled_at: new Date().toISOString(), status: 'scheduled', lifecycle: LC.SCHEDULED,
  }).select().single();

  await ensureAutoSubmission(admin, fixture!.id, clubId, false); // снимок текущего состава игрока
  await ensureAutoSubmission(admin, fixture!.id, bot.id, true);
  await resolveFixture(admin, fixture!.id);
  void user;
  redirect(`/dashboard/match/${fixture!.id}`);
}

// Запустить сезон: сгенерировать расписание (матчи разрешает orchestrator/cron).
export async function startSeason() {
  const { clubId } = await requireClub();
  const admin = createAdminClient();
  const season = await ensureSeason(admin);
  if (season.created) {
    await applyTransaction(admin, clubId, SEASON_SPONSOR_REWARD, 'SPONSOR', `Спонсор (сезон ${season.number})`);
  }
  await generateSchedule(admin, { minBots: 4, intervalMinutes: 10 });
  revalidatePath('/dashboard/match');
  revalidatePath('/dashboard');
}
