'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { revalidatePath } from 'next/cache';
import { ensureSeason, createBotClub, generateSchedule } from '@/lib/game/league';
import { ensureAutoSubmission, submitHumanLineup } from '@/lib/game/submissions';
import { resolveFixture, recordView, ensureSimulated, tryPublish } from '@/lib/game/orchestrator';
import { applyLiveSub } from '@/lib/game/runMatch';
import { createSession, advanceSession, commandSubs, finalizeSession, setLiveControl, type LiveSnapshot } from '@/lib/game/matchSession';
import { applyTransaction } from '@/lib/game/finance';
import { SEASON_SPONSOR_REWARD } from '@/lib/game/economy';
import { LC } from '@/lib/game/lifecycle';
import { MATCHDAY_READY_WINDOW_HOURS } from '@/lib/game/config';

async function requireClub() {
  const supabase = await createClient();
  const user = await getCurrentUser();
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

  // Соперник-бот/оба готовы → фикстура READY, диспетчер покажет «Матч готов».
  // Иначе ждём соперника-человека.
  if (lifecycle === LC.READY || lifecycle === LC.HIDDEN || lifecycle === LC.PUBLISHED) redirect(`/dashboard/match/${fixtureId}`);
  redirect('/dashboard/match?waiting=1');
}

// Проверка участия (через service role, но сверяем владельца)
async function assertParticipant(admin: ReturnType<typeof createAdminClient>, fixtureId: string, clubId: string) {
  const { data: fx } = await admin.from('fixtures').select('home_club_id, away_club_id').eq('id', fixtureId).maybeSingle();
  if (!fx || (fx.home_club_id !== clubId && fx.away_club_id !== clubId)) redirect('/dashboard/match');
}

// «Смотреть матч»: создаём/возобновляем authoritative live-сессию и открываем вьюер.
export async function watchMatch(formData: FormData) {
  const fixtureId = String(formData.get('fixtureId') ?? '');
  const { clubId } = await requireClub();
  const admin = createAdminClient();
  await assertParticipant(admin, fixtureId, clubId);
  const snap = await createSession(admin, fixtureId);
  if (!snap) { await ensureSimulated(admin, fixtureId); } // фолбэк, если сессию не собрать
  redirect(`/dashboard/match/${fixtureId}/live`);
}

// LIVE: продвинуть сессию по серверному времени (authoritative). Возвращает снимок.
export async function liveAdvance(fixtureId: string): Promise<LiveSnapshot | null> {
  const { clubId } = await requireClub();
  const admin = createAdminClient();
  await assertParticipant(admin, fixtureId, clubId);
  return advanceSession(admin, fixtureId);
}

// LIVE: скорость/пауза — только Human-vs-Bot (в HvH нельзя останавливать соперника).
export async function liveControl(fixtureId: string, rate?: number, paused?: boolean): Promise<{ ok: boolean }> {
  const { clubId } = await requireClub();
  const admin = createAdminClient();
  await assertParticipant(admin, fixtureId, clubId);
  const { data: fx } = await admin.from('fixtures')
    .select('home:home_club_id(owner_id), away:away_club_id(owner_id)').eq('id', fixtureId).maybeSingle();
  const hvh = !!(fx && (fx.home as unknown as { owner_id: string | null })?.owner_id && (fx.away as unknown as { owner_id: string | null })?.owner_id);
  if (hvh) return { ok: false }; // общий матч нельзя ускорять/ставить на паузу
  const ok = await setLiveControl(admin, fixtureId, { rate, paused });
  return { ok };
}

// LIVE: замены своей команды — одна или сразу несколько (атомарно).
export async function liveCommands(
  fixtureId: string, pairs: { outId: string; inId: string }[],
): Promise<{ ok: boolean; error?: string; snapshot?: LiveSnapshot }> {
  const { clubId } = await requireClub();
  const admin = createAdminClient();
  await assertParticipant(admin, fixtureId, clubId);
  return commandSubs(admin, fixtureId, clubId, pairs.slice(0, 5));
}

// LIVE: финализация (ровно раз) → отчёт.
export async function liveFinalize(fixtureId: string): Promise<{ ok: boolean }> {
  const { user, clubId } = await requireClub();
  const admin = createAdminClient();
  await assertParticipant(admin, fixtureId, clubId);
  await finalizeSession(admin, fixtureId);
  await recordView(admin, fixtureId, user.id, 'complete');
  await tryPublish(admin, fixtureId);
  revalidatePath('/dashboard/match'); revalidatePath('/dashboard');
  return { ok: true };
}

// «Получить результат сразу» / «Показать итог»: рассчитать, отметить просмотр,
// опубликовать (для матча с ботом — сразу) и открыть отчёт. Без проигрывания.
export async function instantResult(formData: FormData) {
  const fixtureId = String(formData.get('fixtureId') ?? '');
  const { user, clubId } = await requireClub();
  const admin = createAdminClient();
  await assertParticipant(admin, fixtureId, clubId);
  // Если уже идёт live-сессия — доигрываем её тем же движком (с учётом замен);
  // иначе обычный precompute.
  const finalized = await finalizeSession(admin, fixtureId);
  if (!finalized) await ensureSimulated(admin, fixtureId);
  await recordView(admin, fixtureId, user.id, 'skip');
  await tryPublish(admin, fixtureId);
  revalidatePath('/dashboard/match'); revalidatePath('/dashboard');
  // ВСЕГДА в отчёт: он рендерится по сохранённой симуляции (результат неизменяем).
  redirect(`/dashboard/match/${fixtureId}/report`);
}

// «Отчёт о матче» на FULL_TIME: отметить просмотр и ВСЕГДА открыть отчёт.
export async function finishWatch(formData: FormData) {
  const fixtureId = String(formData.get('fixtureId') ?? '');
  const { user, clubId } = await requireClub();
  const admin = createAdminClient();
  await assertParticipant(admin, fixtureId, clubId);
  await ensureSimulated(admin, fixtureId);
  await recordView(admin, fixtureId, user.id, 'complete');
  await tryPublish(admin, fixtureId);
  revalidatePath('/dashboard/match'); revalidatePath('/dashboard');
  redirect(`/dashboard/match/${fixtureId}/report`);
}

// Ручная замена во время LIVE-просмотра (влияет на будущий ход матча).
export async function subLive(formData: FormData): Promise<{ ok: boolean; error?: string; subsUsed?: number }> {
  const fixtureId = String(formData.get('fixtureId') ?? '');
  const outId = String(formData.get('outId') ?? '');
  const inId = String(formData.get('inId') ?? '');
  const minute = Number(formData.get('minute') ?? 0);
  const { clubId } = await requireClub();
  const admin = createAdminClient();
  await assertParticipant(admin, fixtureId, clubId);
  return applyLiveSub(admin, fixtureId, clubId, minute, outId, inId);
}

// Новый товарищеский матч против бота: создаём → READY → диспетчер (гейт).
// Независимые шаги идут параллельно; готовность ставим сразу, без resolveFixture:
// обе заявки создаются здесь же, перепроверять их (≈10 запросов) незачем.
export async function playFriendly() {
  const { clubId } = await requireClub();
  const admin = createAdminClient();

  const [{ data: bot }, season] = await Promise.all([
    admin.from('clubs').select('id').eq('is_bot', true).limit(1).maybeSingle(),
    ensureSeason(admin),
  ]);
  const botId = bot?.id ?? await createBotClub(admin);

  const { data: fixture } = await admin.from('fixtures').insert({
    season_id: season.id, round: 0, kind: 'friendly',
    home_club_id: clubId, away_club_id: botId,
    scheduled_at: new Date().toISOString(), status: 'scheduled', lifecycle: LC.SCHEDULED,
  }).select('id').single();

  await Promise.all([
    ensureAutoSubmission(admin, fixture!.id, clubId, false), // текущий состав игрока
    ensureAutoSubmission(admin, fixture!.id, botId, true),
  ]);
  // Тот же итог, что дал бы resolveFixture для матча человек–бот: READY + дедлайн.
  await admin.from('fixtures').update({
    lifecycle: LC.READY,
    ready_deadline_at: new Date(Date.now() + MATCHDAY_READY_WINDOW_HOURS * 3_600_000).toISOString(),
  }).eq('id', fixture!.id);
  revalidatePath('/dashboard/match');
  redirect(`/dashboard/match/${fixture!.id}`); // диспетчер → «Матч готов»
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
