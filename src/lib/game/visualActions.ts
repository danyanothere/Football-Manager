// Визуальный слой поверх authoritative-движка. НЕ решает исход матча —
// только переводит уже посчитанные события в упорядоченный визуальный таймлайн
// и определяет, что показано зрителю на данной визуальной минуте.
// Ключевой инвариант: гол «раскрывается» (меняет счёт) ТОЛЬКО после того,
// как связанная с ним визуальная последовательность (удар→ворота) завершилась.

export type VisualActionType =
  | 'KICKOFF' | 'BALL_CARRY' | 'PASS' | 'THROUGH_BALL' | 'SHOT' | 'SHOT_ON_TARGET'
  | 'MISS' | 'SAVE' | 'GOAL' | 'FOUL' | 'YELLOW_CARD' | 'RED_CARD' | 'OFFSIDE'
  | 'CORNER' | 'SET_PIECE' | 'INJURY' | 'SUBSTITUTION' | 'HALF_TIME' | 'FULL_TIME';

export type EngineEvent = {
  minute: number; type: string; clubId: string | null; playerId: string | null; text: string; stoppage?: number;
};

export type VisualAction = {
  id: string;
  gameMinute: number;      // игровая минута события (для сортировки/раскрытия)
  seq: number;             // порядок внутри одной минуты (buildup идёт перед голом)
  type: VisualActionType;
  clubId: string | null;
  playerId: string | null;
  text: string;
  stoppage?: number;
  commitsScore: boolean;   // меняет ли счёт при завершении визуальной последовательности
  side: 'home' | 'away' | null;
};

const TYPE_MAP: Record<string, VisualActionType> = {
  goal: 'GOAL', yellow_card: 'YELLOW_CARD', red_card: 'RED_CARD', injury: 'INJURY',
  substitution: 'SUBSTITUTION', offside: 'OFFSIDE', foul: 'FOUL', corner: 'CORNER',
  shot: 'SHOT', save: 'SAVE', miss: 'MISS',
};

export const actionId = (e: EngineEvent, i: number) => `${e.minute}-${e.stoppage ?? 0}-${e.type}-${e.playerId ?? 'x'}-${i}`;

// Перевод engine-событий в упорядоченный визуальный таймлайн.
// Сортировка: по (minute, stoppage); в пределах минуты гол получает больший seq,
// чтобы прочие события той же минуты показались раньше самого гола.
export function buildTimeline(events: EngineEvent[], homeClubId: string): VisualAction[] {
  const withIdx = events.map((e, i) => ({ e, i }));
  withIdx.sort((a, b) => {
    const ka = a.e.minute + (a.e.stoppage ?? 0) / 100;
    const kb = b.e.minute + (b.e.stoppage ?? 0) / 100;
    if (ka !== kb) return ka - kb;
    const ga = a.e.type === 'goal' ? 1 : 0; const gb = b.e.type === 'goal' ? 1 : 0;
    if (ga !== gb) return ga - gb;
    return a.i - b.i;
  });
  return withIdx.map(({ e, i }, seq) => ({
    id: actionId(e, i),
    gameMinute: e.minute,
    seq,
    type: TYPE_MAP[e.type] ?? 'BALL_CARRY',
    clubId: e.clubId,
    playerId: e.playerId,
    text: e.text,
    stoppage: e.stoppage,
    commitsScore: e.type === 'goal',
    side: e.clubId == null ? null : e.clubId === homeClubId ? 'home' : 'away',
  }));
}

// Что показано зрителю на визуальной минуте playMin.
// completedGoalIds — id голевых действий, чья визуальная последовательность уже
// доиграна (передаётся рендерером). Гол засчитывается ТОЛЬКО если он завершён.
export function revealedAt(
  timeline: VisualAction[], playMin: number, completedGoalIds: ReadonlySet<string>,
): { hs: number; as: number; revealed: VisualAction[] } {
  const revealed = timeline.filter((a) =>
    a.gameMinute <= playMin && (!a.commitsScore || completedGoalIds.has(a.id)));
  let hs = 0, as = 0;
  for (const a of revealed) if (a.commitsScore) { if (a.side === 'home') hs++; else if (a.side === 'away') as++; }
  return { hs, as, revealed };
}

// Ближайшее незавершённое голевое действие, «созревшее» по времени (для запуска
// анимации удара). Возвращает undefined, если раскрывать пока нечего.
export function nextPendingGoal(
  timeline: VisualAction[], playMin: number, completedGoalIds: ReadonlySet<string>,
): VisualAction | undefined {
  return timeline.find((a) => a.commitsScore && a.gameMinute <= playMin && !completedGoalIds.has(a.id));
}
