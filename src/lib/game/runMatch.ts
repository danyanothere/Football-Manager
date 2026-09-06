// Серверный модуль: сборка команд из БД, запуск симуляции и запись
// результатов (события, статистика игроков, таблица). Используется
// и ручным матчем, и планировщиком (cron).
import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { ensureLineup } from './league';
import { applyTransaction } from './finance';
import { MATCH_WIN_REWARD, MATCH_DRAW_REWARD, MATCH_LOSS_REWARD } from './economy';
import { simulateMatch, type EngineTeam, type EnginePlayer, type SubRule, type MatchResult } from './engine';
import type { PositionType, TacticStyle } from './types';

type Admin = ReturnType<typeof createAdminClient>;

// Собрать команду для движка из данных клуба
export async function buildTeam(admin: Admin, clubId: string): Promise<EngineTeam> {
  const { data: club } = await admin.from('clubs').select('*').eq('id', clubId).single();
  const { data: tactics } = await admin.from('tactics').select('*').eq('club_id', clubId).maybeSingle();
  const { data: lineup } = await admin
    .from('lineup_slots').select('slot, is_starter, players(*)').eq('club_id', clubId);
  const { data: rules } = await admin
    .from('sub_rules').select('*').eq('club_id', clubId).eq('is_active', true);

  const toEngine = (row: { slot: string | null; players: unknown }): EnginePlayer => {
    const p = row.players as {
      id: string; first_name: string; last_name: string; position: PositionType;
      pace: number; shooting: number; passing: number; dribbling: number;
      defending: number; physical: number; goalkeeping: number;
    };
    return {
      id: p.id, name: `${p.first_name} ${p.last_name}`, position: p.position,
      slot: (row.slot as EnginePlayer['slot']) ?? null,
      pace: p.pace, shooting: p.shooting, passing: p.passing, dribbling: p.dribbling,
      defending: p.defending, physical: p.physical, goalkeeping: p.goalkeeping,
    };
  };

  return {
    clubId,
    name: club!.name,
    style: (tactics?.style ?? 'possession') as TacticStyle,
    defensiveLine: tactics?.defensive_line ?? 50,
    tempo: tactics?.tempo ?? 50,
    aggression: tactics?.aggression ?? 50,
    starters: (lineup ?? []).filter((l) => l.is_starter).map(toEngine),
    bench: (lineup ?? []).filter((l) => !l.is_starter).map(toEngine),
    subRules: (rules ?? []).map((r): SubRule => ({
      priority: r.priority, condition: r.condition, minute: r.minute,
      out_player_id: r.out_player_id, in_player_id: r.in_player_id, out_position: r.out_position,
    })),
  };
}

// Записать результат матча: события, статы игроков, таблица; отметить finished
export async function persistResult(
  admin: Admin, fixtureId: string, seasonId: string,
  homeId: string, awayId: string, result: MatchResult,
  lineups?: unknown
) {
  await admin.from('fixtures').update({
    status: 'finished',
    home_score: result.homeScore,
    away_score: result.awayScore,
    snapshot: { stats: result.stats, lineups },
  }).eq('id', fixtureId);

  // События
  await admin.from('match_events').insert(result.events.map((e) => ({
    fixture_id: fixtureId, minute: e.minute, type: e.type,
    club_id: e.clubId ?? null, player_id: e.playerId ?? null,
    detail: { ...e.detail, text: e.text },
  })));

  // Статистика игроков (накопительно)
  const ids = Object.keys(result.contributions);
  const { data: existing } = await admin.from('player_stats').select('*').in('player_id', ids);
  const prevMap = new Map((existing ?? []).map((s) => [s.player_id, s]));
  await admin.from('player_stats').upsert(ids.map((id) => {
    const c = result.contributions[id];
    const p = prevMap.get(id);
    return {
      player_id: id,
      appearances: (p?.appearances ?? 0) + 1,
      minutes: (p?.minutes ?? 0) + c.minutes,
      goals: (p?.goals ?? 0) + c.goals,
      assists: (p?.assists ?? 0) + c.assists,
      yellow_cards: (p?.yellow_cards ?? 0) + c.yellow,
      red_cards: (p?.red_cards ?? 0) + c.red,
      clean_sheets: (p?.clean_sheets ?? 0) + c.cleanSheet,
      rating_sum: Number(p?.rating_sum ?? 0) + c.rating,
      rating_count: (p?.rating_count ?? 0) + 1,
      updated_at: new Date().toISOString(),
    };
  }), { onConflict: 'player_id' });

  // Таблица
  const { data: rows } = await admin.from('season_clubs')
    .select('*').eq('season_id', seasonId).in('club_id', [homeId, awayId]);
  const cur = new Map((rows ?? []).map((r) => [r.club_id, r]));
  const row = (clubId: string, gf: number, ga: number) => {
    const p = cur.get(clubId);
    const win = gf > ga, draw = gf === ga;
    return {
      season_id: seasonId, club_id: clubId,
      played: (p?.played ?? 0) + 1,
      won: (p?.won ?? 0) + (win ? 1 : 0),
      drawn: (p?.drawn ?? 0) + (draw ? 1 : 0),
      lost: (p?.lost ?? 0) + (!win && !draw ? 1 : 0),
      gf: (p?.gf ?? 0) + gf, ga: (p?.ga ?? 0) + ga,
      points: (p?.points ?? 0) + (win ? 3 : draw ? 1 : 0),
    };
  };
  await admin.from('season_clubs').upsert(
    [row(homeId, result.homeScore, result.awayScore), row(awayId, result.awayScore, result.homeScore)],
    { onConflict: 'season_id,club_id' }
  );

  // Денежные награды за матч — только клубам игроков (не ботам)
  const { data: cl } = await admin.from('clubs').select('id, owner_id').in('id', [homeId, awayId]);
  for (const c of cl ?? []) {
    if (!c.owner_id) continue;
    const gf = c.id === homeId ? result.homeScore : result.awayScore;
    const ga = c.id === homeId ? result.awayScore : result.homeScore;
    const reward = gf > ga ? MATCH_WIN_REWARD : gf === ga ? MATCH_DRAW_REWARD : MATCH_LOSS_REWARD;
    const label = gf > ga ? 'Победа в матче' : gf === ga ? 'Ничья в матче' : 'Поражение в матче';
    await applyTransaction(admin, c.id, reward, 'MATCH_REWARD', label);
  }
}

// Симулировать одну запланированную фикстуру целиком
export async function simulateFixture(admin: Admin, fixture: {
  id: string; season_id: string; home_club_id: string; away_club_id: string; seed: number | null;
}) {
  const seed = fixture.seed ?? Math.floor(Math.random() * 2_000_000_000);
  await ensureLineup(admin, fixture.home_club_id);
  await ensureLineup(admin, fixture.away_club_id);
  const home = await buildTeam(admin, fixture.home_club_id);
  const away = await buildTeam(admin, fixture.away_club_id);
  const result = simulateMatch(home, away, seed);
  await admin.from('fixtures').update({ seed }).eq('id', fixture.id);

  // Снимок расстановок для точного повтора (координаты из схем)
  const lineups = await buildLineupSnapshot(admin, fixture.home_club_id, fixture.away_club_id, home, away);
  await persistResult(admin, fixture.id, fixture.season_id, fixture.home_club_id, fixture.away_club_id, result, lineups);
  return result;
}

// Собрать позиционированные составы (name + x,y) из схем клубов
async function buildLineupSnapshot(
  admin: Admin, homeId: string, awayId: string,
  home: { starters: { name: string; slot: string | null; position: string }[] },
  away: { starters: { name: string; slot: string | null; position: string }[] }
) {
  type TacticRow = { club_id: string; formation_id: string; custom_positions?: Record<string, { x: number; y: number }> };
  let tacticsRows: TacticRow[] | null = null;
  const withCustom = await admin.from('tactics').select('club_id, formation_id, custom_positions').in('club_id', [homeId, awayId]);
  if (withCustom.error) {
    const withoutCustom = await admin.from('tactics').select('club_id, formation_id').in('club_id', [homeId, awayId]);
    tacticsRows = (withoutCustom.data ?? []) as TacticRow[];
  } else {
    tacticsRows = (withCustom.data ?? []) as TacticRow[];
  }
  const formIdByClub = new Map((tacticsRows ?? []).map((t) => [t.club_id, t.formation_id]));
  const customByClub = new Map((tacticsRows ?? []).map((t) => [t.club_id, (t.custom_positions ?? {}) as Record<string, { x: number; y: number }>]));
  const { data: formations } = await admin.from('formations').select('id, slots');
  const slotsByForm = new Map((formations ?? []).map((f) => [f.id, f.slots as { slot: string; x: number; y: number; pos?: PositionType }[]]));

  // Раскладываем стартеров по слотам схемы ПО ПОЗИЦИИ (как на экране тактики)
  const SLOT_POS: Record<string, PositionType> = {
    GK:'GK', LB:'DEF',LCB:'DEF',CB:'DEF',RCB:'DEF',RB:'DEF',LWB:'DEF',RWB:'DEF',
    CDM:'MID',LCM:'MID',CM:'MID',RCM:'MID',CAM:'MID',LM:'MID',RM:'MID',
    LW:'FWD',RW:'FWD',LST:'FWD',ST:'FWD',RST:'FWD',CF:'FWD',
  };
  const positioned = (clubId: string, starters: { name: string; slot: string | null; position: string }[]) => {
    const slots = slotsByForm.get(formIdByClub.get(clubId) ?? '4-4-2') ?? [];
    const custom = customByClub.get(clubId) ?? {};
    const used = new Set<number>();
    return slots.map((s) => {
      const need = s.pos ?? SLOT_POS[s.slot] ?? 'MID';
      let idx = starters.findIndex((x, i) => !used.has(i) && x.position === need);
      if (idx === -1) idx = starters.findIndex((_, i) => !used.has(i));
      if (idx >= 0) used.add(idx);
      const p = idx >= 0 ? starters[idx] : undefined;
      const c = custom[s.slot] ?? { x: s.x, y: s.y };
      return { name: (p?.name ?? '').trim().split(/\s+/).slice(-1)[0] || '', x: c.x, y: c.y, position: (p?.position ?? need) as PositionType };
    });
  };

  return {
    home: { players: positioned(homeId, home.starters) },
    away: { players: positioned(awayId, away.starters) },
  };
}
