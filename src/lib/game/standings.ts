// Чистая логика турнирной таблицы и порядка туров.
// Без побочных эффектов и импортов сервера — легко тестируется.

export type StandRow = {
  club_id: string;
  played: number; won: number; drawn: number; lost: number;
  gf: number; ga: number; points: number;
};

export function blankRow(club_id: string): StandRow {
  return { club_id, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 };
}

// Применить результат матча к строке клуба (gf/ga — с точки зрения клуба).
export function applyResult(prev: StandRow | undefined, club_id: string, gf: number, ga: number): StandRow {
  const p = prev ?? blankRow(club_id);
  const win = gf > ga, draw = gf === ga;
  return {
    club_id,
    played: p.played + 1,
    won: p.won + (win ? 1 : 0),
    drawn: p.drawn + (draw ? 1 : 0),
    lost: p.lost + (!win && !draw ? 1 : 0),
    gf: p.gf + gf,
    ga: p.ga + ga,
    points: p.points + (win ? 3 : draw ? 1 : 0),
  };
}

// Сортировка: очки → разница мячей → забитые.
export function sortStandings<T extends { points: number; gf: number; ga: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => b.points - a.points || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
}

// Порядок туров: ближайший несыгранный тур клуба.
export type FixtureLite = { round: number; home_club_id: string; away_club_id: string; status: 'scheduled' | 'finished' };

export function nextScheduledRound(fixtures: FixtureLite[], clubId: string): number | null {
  const mine = fixtures
    .filter((f) => f.status === 'scheduled' && (f.home_club_id === clubId || f.away_club_id === clubId))
    .sort((a, b) => a.round - b.round);
  return mine.length ? mine[0].round : null;
}
