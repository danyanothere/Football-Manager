// Чистая логика жизненного цикла фикстуры и разрешения готовности.
// Без БД и импортов сервера — тестируется напрямую.
import type { Controller } from './controller';

// Статусы жизненного цикла (храним в fixtures.lifecycle как text).
export const LC = {
  SCHEDULED: 'scheduled',
  WAITING: 'waiting',          // ждём submissions человек(а)
  READY: 'ready',              // все submissions есть / дедлайн — можно симулировать
  SIMULATING: 'simulating',    // один воркер получил lock
  HIDDEN: 'simulated_hidden',  // результат рассчитан, но не опубликован
  PUBLISHED: 'published',      // финал: счёт/таблица/награды доступны
  CANCELLED: 'cancelled',
} as const;
export type Lifecycle = (typeof LC)[keyof typeof LC];

export const TERMINAL: Lifecycle[] = [LC.PUBLISHED, LC.CANCELLED];
export const isTerminal = (lc: string) => (TERMINAL as string[]).includes(lc);

export type Side = { controller: Controller; submitted: boolean };

// Бот считается «подтвердившим» автоматически.
export const effectiveSubmitted = (s: Side) => s.submitted || s.controller === 'BOT';

// Разрешение готовности матча.
//  - botsToCreate: для каких сторон сервер должен создать bot-submission;
//  - ready: можно ли переводить в READY (все submissions ИЛИ дедлайн);
//  - waitingOnHuman: ждём ли ещё живого менеджера (для статуса UI/inbox).
export function matchReadiness(
  home: Side, away: Side, now: number, deadline: number | null,
): { botsToCreate: ('home' | 'away')[]; ready: boolean; waitingOnHuman: boolean } {
  const botsToCreate: ('home' | 'away')[] = [];
  if (home.controller === 'BOT' && !home.submitted) botsToCreate.push('home');
  if (away.controller === 'BOT' && !away.submitted) botsToCreate.push('away');

  const allSubmitted = effectiveSubmitted(home) && effectiveSubmitted(away);
  const deadlinePassed = deadline != null && now >= deadline;
  const ready = allSubmitted || deadlinePassed;

  const waitingOnHuman =
    (home.controller === 'HUMAN' && !home.submitted) ||
    (away.controller === 'HUMAN' && !away.submitted);

  return { botsToCreate, ready: ready, waitingOnHuman: waitingOnHuman && !deadlinePassed };
}

// Публиковать ли скрытый матч (после того как рассчитан).
//  BOT vs BOT           → сразу;
//  участники-люди       → когда все просмотрели/пропустили ИЛИ дедлайн публикации.
export function shouldPublish(
  humanViewers: { done: boolean }[], now: number, publishDeadline: number | null,
): boolean {
  if (humanViewers.length === 0) return true; // нет людей — публикуем немедленно
  if (humanViewers.every((v) => v.done)) return true;
  if (publishDeadline != null && now >= publishDeadline) return true;
  return false;
}

// Тур завершён, только если все его фикстуры в терминальном статусе.
export function roundComplete(fixtures: { lifecycle: string }[]): boolean {
  return fixtures.length > 0 && fixtures.every((f) => isTerminal(f.lifecycle));
}

// Доступ к отчёту о матче:
//  'report' — показать отчёт (результат неизменяем);
//  'gate'   — участник ещё не смотрел → на экран «Матч готов»;
//  'deny'   — не участник и матч не опубликован → в матч-центр.
// Гарантирует: досмотревший матч НИКОГДА не попадает обратно на гейт.
export function reportAccess(published: boolean, isParticipant: boolean, viewed: boolean): 'report' | 'gate' | 'deny' {
  if (published) return 'report';
  if (!isParticipant) return 'deny';
  return viewed ? 'report' : 'gate';
}
