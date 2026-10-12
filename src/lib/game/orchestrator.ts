// Единственный авторитетный сервис разрешения матчей.
// Запускается из cron/tick и после submission пользователя (но ТОЛЬКО для
// его собственной фикстуры). Ни один клиентский запрос не симулирует чужой матч.
import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { getClubControllerType } from './controller';
import { LC, matchReadiness, shouldPublish, type Side } from './lifecycle';
import { ensureAutoSubmission } from './submissions';
import { simulateReadyFixture, publishFixture } from './runMatch';
import { notifyClubOwner } from './notifications';
import { MATCHDAY_READY_WINDOW_HOURS, PUBLISH_WINDOW_HOURS } from './config';

type Admin = ReturnType<typeof createAdminClient>;
const HOUR = 3_600_000;

type FixtureFull = {
  id: string; season_id: string; round: number; kind: string; lifecycle: string;
  home_club_id: string; away_club_id: string; seed: number | null;
  ready_deadline_at: string | null;
};

async function loadFixture(admin: Admin, id: string): Promise<FixtureFull | null> {
  const { data } = await admin.from('fixtures')
    .select('id, season_id, round, kind, lifecycle, home_club_id, away_club_id, seed, ready_deadline_at')
    .eq('id', id).maybeSingle();
  return (data as FixtureFull) ?? null;
}

async function sideState(admin: Admin, fixtureId: string, clubId: string): Promise<Side & { ownerId: string | null }> {
  const [{ data: club }, { data: sub }] = await Promise.all([
    admin.from('clubs').select('owner_id').eq('id', clubId).maybeSingle(),
    admin.from('fixture_submissions').select('id').eq('fixture_id', fixtureId).eq('club_id', clubId).maybeSingle(),
  ]);
  const controller = getClubControllerType({ owner_id: club?.owner_id ?? null });
  return { controller, submitted: !!sub, ownerId: club?.owner_id ?? null };
}

// Разрешить ОДНУ фикстуру: создать bot-submissions, дедлайн-фолбэк, симуляция.
// Никогда не трогает другие матчи. Возвращает актуальный lifecycle.
export async function resolveFixture(admin: Admin, fixtureId: string): Promise<string> {
  let fx = await loadFixture(admin, fixtureId);
  if (!fx || fx.lifecycle === LC.PUBLISHED || fx.lifecycle === LC.CANCELLED) return fx?.lifecycle ?? 'missing';
  // Матч уже рассчитан/считается — готовностью его больше не трогаем,
  // публикацией занимается tryPublish (иначе можно случайно пересчитать).
  if (fx.lifecycle === LC.SIMULATING || fx.lifecycle === LC.HIDDEN) return fx.lifecycle;

  const now = Date.now();
  let [home, away] = await Promise.all([sideState(admin, fx.id, fx.home_club_id), sideState(admin, fx.id, fx.away_club_id)]);

  // Бот-submissions создаём сразу
  const pre = matchReadiness(home, away, now, fx.ready_deadline_at ? Date.parse(fx.ready_deadline_at) : null);
  for (const s of pre.botsToCreate) {
    await ensureAutoSubmission(admin, fx.id, s === 'home' ? fx.home_club_id : fx.away_club_id, true);
  }

  // Дедлайн для людей: выставляем при первом заходе, если ещё нет
  const anyHuman = home.controller === 'HUMAN' || away.controller === 'HUMAN';
  if (anyHuman && !fx.ready_deadline_at) {
    const deadline = new Date(now + MATCHDAY_READY_WINDOW_HOURS * HOUR).toISOString();
    await admin.from('fixtures').update({ ready_deadline_at: deadline, lifecycle: LC.WAITING }).eq('id', fx.id);
    fx = { ...fx, ready_deadline_at: deadline, lifecycle: LC.WAITING };
  }

  const deadlineMs = fx.ready_deadline_at ? Date.parse(fx.ready_deadline_at) : null;

  // Дедлайн-фолбэк: истёк срок, а человек не подал состав → берём последний сохранённый
  if (deadlineMs != null && now >= deadlineMs) {
    if (home.controller === 'HUMAN' && !home.submitted) {
      await ensureAutoSubmission(admin, fx.id, fx.home_club_id, false);
      await notifyClubOwner(admin, fx.home_club_id, 'MATCH_RESULT', 'Срок подготовки истёк',
        'На матч был использован последний сохранённый состав.', '/dashboard/match');
    }
    if (away.controller === 'HUMAN' && !away.submitted) {
      await ensureAutoSubmission(admin, fx.id, fx.away_club_id, false);
      await notifyClubOwner(admin, fx.away_club_id, 'MATCH_RESULT', 'Срок подготовки истёк',
        'На матч был использован последний сохранённый состав.', '/dashboard/match');
    }
  }

  // Пересчитать готовность
  [home, away] = await Promise.all([sideState(admin, fx.id, fx.home_club_id), sideState(admin, fx.id, fx.away_club_id)]);
  const rd = matchReadiness(home, away, now, deadlineMs);
  if (!rd.ready) return fx.lifecycle;

  const humans = [home.ownerId, away.ownerId].filter(Boolean) as string[];
  const deadlinePassed = deadlineMs != null && now >= deadlineMs;

  // BOT vs BOT (или дедлайн для людей): симулируем и публикуем сразу
  if (humans.length === 0 || deadlinePassed) {
    await admin.from('fixtures').update({ lifecycle: LC.READY }).eq('id', fx.id).in('lifecycle', [LC.SCHEDULED, LC.WAITING]);
    const { data: locked } = await admin.from('fixtures')
      .update({ lifecycle: LC.SIMULATING }).eq('id', fx.id).eq('lifecycle', LC.READY).select('id').maybeSingle();
    if (!locked) return (await loadFixture(admin, fx.id))?.lifecycle ?? LC.SIMULATING;
    const result = await simulateReadyFixture(admin, fx);
    if (!result) { await admin.from('fixtures').update({ lifecycle: LC.WAITING }).eq('id', fx.id); return LC.WAITING; }
    await publishFixture(admin, fx.id);
    return LC.PUBLISHED;
  }

  // Участник-человек: только READY. Симуляция запускается ПО ВЫБОРУ игрока
  // (Смотреть / Результат сразу) — BOT-матч заранее НЕ рассчитывается.
  const { data: becameReady } = await admin.from('fixtures')
    .update({ lifecycle: LC.READY }).eq('id', fx.id).in('lifecycle', [LC.SCHEDULED, LC.WAITING]).select('id').maybeSingle();
  if (becameReady) {
    for (const uid of humans) {
      await notifyClubOwner(admin, uid === home.ownerId ? fx.home_club_id : fx.away_club_id,
        'MATCH_READY', 'Соперник готов', 'Матч готов к старту — выберите «Смотреть» или «Результат сразу».', '/dashboard/match');
    }
  }
  return LC.READY;
}

// Гарантировать расчёт матча (READY → simulated_hidden) по требованию игрока.
// Идемпотентно; атомарный lock. Возвращает актуальный lifecycle.
export async function ensureSimulated(admin: Admin, fixtureId: string): Promise<string> {
  const fx = await loadFixture(admin, fixtureId);
  if (!fx) return 'missing';
  if (fx.lifecycle === LC.HIDDEN || fx.lifecycle === LC.PUBLISHED) return fx.lifecycle;
  // Ещё не готов (нет обеих submissions) — попробуем довести до READY
  if (fx.lifecycle !== LC.READY) { const lc = await resolveFixture(admin, fixtureId); if (lc !== LC.READY) return lc; }
  const { data: locked } = await admin.from('fixtures')
    .update({ lifecycle: LC.SIMULATING }).eq('id', fixtureId).eq('lifecycle', LC.READY).select('id').maybeSingle();
  if (!locked) return (await loadFixture(admin, fixtureId))?.lifecycle ?? LC.SIMULATING;
  const fresh = await loadFixture(admin, fixtureId);
  const result = fresh ? await simulateReadyFixture(admin, fresh) : null;
  if (!result) { await admin.from('fixtures').update({ lifecycle: LC.READY }).eq('id', fixtureId); return LC.READY; }
  return LC.HIDDEN;
}

// Попробовать опубликовать ОДИН скрытый матч, если условия выполнены.
export async function tryPublish(admin: Admin, fixtureId: string): Promise<boolean> {
  const { data: fx } = await admin.from('fixtures')
    .select('id, home_club_id, away_club_id, lifecycle').eq('id', fixtureId).maybeSingle();
  if (!fx || fx.lifecycle !== LC.HIDDEN) return false;

  const { data: sim } = await admin.from('fixture_simulations').select('simulated_at').eq('fixture_id', fx.id).maybeSingle();
  const simAt = sim?.simulated_at ? Date.parse(sim.simulated_at) : Date.now();
  const publishDeadline = simAt + PUBLISH_WINDOW_HOURS * HOUR;

  const { data: clubs } = await admin.from('clubs').select('id, owner_id').in('id', [fx.home_club_id, fx.away_club_id]);
  const humanOwners = (clubs ?? []).filter((c) => c.owner_id).map((c) => c.owner_id) as string[];
  const { data: views } = await admin.from('match_view_states')
    .select('user_id, completed_at, skipped_at').eq('fixture_id', fx.id);
  const doneSet = new Set((views ?? []).filter((v) => v.completed_at || v.skipped_at).map((v) => v.user_id));
  const humanViewers = humanOwners.map((uid) => ({ done: doneSet.has(uid) }));

  if (!shouldPublish(humanViewers, Date.now(), publishDeadline)) return false;
  const ok = await publishFixture(admin, fx.id);
  if (ok) {
    for (const c of clubs ?? []) {
      if (c.owner_id) await notifyClubOwner(admin, c.id, 'MATCH_RESULT', 'Матч завершён', 'Результат матча опубликован.', '/dashboard/round');
    }
  }
  return ok;
}

// Пользователь досмотрел / пропустил свой матч. Только своя view-state; потом
// проверяем публикацию (для HvH публикуем, когда оба готовы).
export async function recordView(admin: Admin, fixtureId: string, userId: string, mode: 'complete' | 'skip') {
  const now = new Date().toISOString();
  await admin.from('match_view_states').upsert({
    fixture_id: fixtureId, user_id: userId,
    completed_at: mode === 'complete' ? now : null,
    skipped_at: mode === 'skip' ? now : null,
  }, { onConflict: 'fixture_id,user_id' });
  await tryPublish(admin, fixtureId);
}

async function publishEligibleHidden(admin: Admin) {
  const { data: hidden } = await admin.from('fixtures').select('id').eq('lifecycle', LC.HIDDEN);
  for (const fx of hidden ?? []) await tryPublish(admin, fx.id);
}

// Точка входа cron: разрешить текущий тур + опубликовать готовые скрытые.
export async function resolveEligibleFixtures(admin: Admin): Promise<{ resolved: number; published: number }> {
  const { data: season } = await admin.from('seasons').select('id').eq('is_current', true).maybeSingle();
  let resolved = 0;
  if (season) {
    // Текущий открытый тур = минимальный round среди незавершённых фикстур
    const { data: openFx } = await admin.from('fixtures')
      .select('id, round, lifecycle').eq('season_id', season.id)
      .not('lifecycle', 'in', `(${LC.PUBLISHED},${LC.CANCELLED})`)
      .order('round', { ascending: true });
    const currentRound = openFx?.[0]?.round;
    if (currentRound != null) {
      const roundFx = (openFx ?? []).filter((f) => f.round === currentRound);
      for (const f of roundFx) { await resolveFixture(admin, f.id); resolved++; }
    }
  }
  await publishEligibleHidden(admin);
  return { resolved, published: 0 };
}
