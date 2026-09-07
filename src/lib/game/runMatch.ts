// Серверный модуль: сборка команд из БД, запуск симуляции и запись
// результатов (события, статистика игроков, таблица). Используется
// и ручным матчем, и планировщиком (cron).
import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { ensureLineup } from './league';
import { applyTransaction } from './finance';
import { MATCH_WIN_REWARD, MATCH_DRAW_REWARD, MATCH_LOSS_REWARD } from './economy';
import {
  effectiveMultiplier, rollInjuryDuration,
  FITNESS_MATCH_LOSS_BASE, FITNESS_RECOVERY, LEAGUE_HOME_INCOME, LEAGUE_WAGE_PER_ROUND,
  MORALE_WIN, MORALE_DRAW, MORALE_LOSS, MORALE_GOAL_BONUS, MORALE_RED_PENALTY, FORM_WEIGHT_NEW,
} from './config';
import { simulateMatch, type EngineTeam, type EnginePlayer, type SubRule, type MatchResult } from './engine';
import { applyResult, type StandRow } from './standings';
import type { PositionType, TacticStyle } from './types';

type Admin = ReturnType<typeof createAdminClient>;

// Код слота -> натуральная группа позиции (для проверки «не на своём месте»)
const SLOT_TO_POS: Record<string, PositionType> = {
  GK: 'GK', LB: 'DEF', LCB: 'DEF', CB: 'DEF', RCB: 'DEF', RB: 'DEF', LWB: 'DEF', RWB: 'DEF',
  CDM: 'MID', LCM: 'MID', CM: 'MID', RCM: 'MID', CAM: 'MID', LM: 'MID', RM: 'MID',
  LW: 'FWD', RW: 'FWD', LST: 'FWD', ST: 'FWD', RST: 'FWD', CF: 'FWD',
};

// Собрать команду для движка из данных клуба
export async function buildTeam(admin: Admin, clubId: string): Promise<EngineTeam> {
  const { data: club } = await admin.from('clubs').select('*').eq('id', clubId).single();
  const { data: tactics } = await admin.from('tactics').select('*').eq('club_id', clubId).maybeSingle();
  const { data: lineup } = await admin
    .from('lineup_slots').select('slot, is_starter, players(*)').eq('club_id', clubId);
  const { data: rules } = await admin
    .from('sub_rules').select('*').eq('club_id', clubId).eq('is_active', true);

  const toEngine = (row: { slot: string | null; is_starter: boolean; players: unknown }): EnginePlayer => {
    const p = row.players as {
      id: string; first_name: string; last_name: string; position: PositionType;
      pace: number; shooting: number; passing: number; dribbling: number;
      defending: number; physical: number; goalkeeping: number;
      fitness?: number; morale?: number; form?: number;
    };
    const fitness = p.fitness ?? 100, morale = p.morale ?? 75, form = p.form ?? 6.5;
    // Позиция, на которой игрок реально играет (для «не на своём месте»)
    const slotPos = row.is_starter && row.slot ? (SLOT_TO_POS[row.slot] ?? p.position) : p.position;
    const eff = effectiveMultiplier({ fitness, morale, form, natural: p.position, slotPos });
    return {
      id: p.id, name: `${p.first_name} ${p.last_name}`, position: p.position,
      slot: (row.slot as EnginePlayer['slot']) ?? null,
      pace: p.pace, shooting: p.shooting, passing: p.passing, dribbling: p.dribbling,
      defending: p.defending, physical: p.physical, goalkeeping: p.goalkeeping,
      fitness, eff,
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
    // На скамейке — только здоровые (травмированные не выходят на замену)
    bench: (lineup ?? []).filter((l) => !l.is_starter && !(l.players as { is_injured?: boolean }).is_injured).map(toEngine),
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
  lineups?: unknown, friendly = false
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
  const cur = new Map((rows ?? []).map((r) => [r.club_id, r as StandRow]));
  const row = (clubId: string, gf: number, ga: number) => ({
    season_id: seasonId, ...applyResult(cur.get(clubId), clubId, gf, ga),
  });
  await admin.from('season_clubs').upsert(
    [row(homeId, result.homeScore, result.awayScore), row(awayId, result.awayScore, result.homeScore)],
    { onConflict: 'season_id,club_id' }
  );

  // Финансы — только клубам игроков; товарищеские без денег
  const { data: cl } = await admin.from('clubs').select('id, owner_id').in('id', [homeId, awayId]);
  for (const c of cl ?? []) {
    if (!c.owner_id) continue;
    const gf = c.id === homeId ? result.homeScore : result.awayScore;
    const ga = c.id === homeId ? result.awayScore : result.homeScore;
    if (friendly) continue; // товарищеские не приносят денег
    // Премия за результат
    const reward = gf > ga ? MATCH_WIN_REWARD : gf === ga ? MATCH_DRAW_REWARD : MATCH_LOSS_REWARD;
    const label = gf > ga ? 'Победа в матче' : gf === ga ? 'Ничья в матче' : 'Поражение в матче';
    await applyTransaction(admin, c.id, reward, 'MATCH_REWARD', label);
    // Доход с домашнего матча
    if (c.id === homeId) await applyTransaction(admin, c.id, LEAGUE_HOME_INCOME, 'MATCH_INCOME', 'Доход с домашнего матча');
    // Зарплатный фонд за тур
    await applyTransaction(admin, c.id, -LEAGUE_WAGE_PER_ROUND, 'WAGES', 'Зарплаты за тур');
  }
}

// Симулировать одну запланированную фикстуру целиком
export async function simulateFixture(admin: Admin, fixture: {
  id: string; season_id: string; home_club_id: string; away_club_id: string; seed: number | null;
}, friendly = false) {
  const seed = fixture.seed ?? Math.floor(Math.random() * 2_000_000_000);
  await ensureLineup(admin, fixture.home_club_id);
  await ensureLineup(admin, fixture.away_club_id);
  const home = await buildTeam(admin, fixture.home_club_id);
  const away = await buildTeam(admin, fixture.away_club_id);
  const result = simulateMatch(home, away, seed);
  await admin.from('fixtures').update({ seed }).eq('id', fixture.id);

  // Снимок расстановок для точного повтора (координаты из схем)
  const lineups = await buildLineupSnapshot(admin, fixture.home_club_id, fixture.away_club_id, home, away);
  await persistResult(admin, fixture.id, fixture.season_id, fixture.home_club_id, fixture.away_club_id, result, lineups, friendly);

  // Персист состояния игроков (усталость / мораль / форма / травмы)
  try { await updatePlayerConditions(admin, home, away, result, seed); }
  catch (e) { console.error('player condition update skipped (run migration 0010?):', e); }
  return result;
}

// Сыграть текущий тур: матч пользователя + все остальные матчи этого тура (AI).
// Возвращает id матча пользователя и номер тура, либо null (туров больше нет).
export async function playRound(admin: Admin, clubId: string): Promise<{ userFixtureId: string; round: number } | null> {
  const { data: season } = await admin.from('seasons').select('id').eq('is_current', true).maybeSingle();
  if (!season) return null;

  // Ближайший несыгранный матч клуба
  const { data: mine } = await admin.from('fixtures')
    .select('id, season_id, home_club_id, away_club_id, seed, round')
    .eq('season_id', season.id).eq('status', 'scheduled')
    .or(`home_club_id.eq.${clubId},away_club_id.eq.${clubId}`)
    .order('round', { ascending: true }).order('scheduled_at', { ascending: true }).limit(1);
  const userFx = mine?.[0];
  if (!userFx) return null;
  const round = userFx.round;

  // Сначала матч пользователя (официальный — с наградами/зарплатами)
  await simulateFixture(admin, userFx, false);

  // Затем остальные матчи этого тура (AI)
  const { data: others } = await admin.from('fixtures')
    .select('id, season_id, home_club_id, away_club_id, seed, round')
    .eq('season_id', season.id).eq('status', 'scheduled').eq('round', round);
  for (const fx of others ?? []) {
    if (fx.id === userFx.id) continue;
    await simulateFixture(admin, fx, false);
  }

  return { userFixtureId: userFx.id, round };
}

// Обновить состояние игроков после матча: fitness, morale, form, травмы.
async function updatePlayerConditions(admin: Admin, home: EngineTeam, away: EngineTeam, result: MatchResult, seed: number) {
  const rnd = (() => { let a = (seed ^ 0x9e3779b9) >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
  const injuredIds = new Set(result.events.filter((e) => e.type === 'injury').map((e) => e.playerId!));
  const sides: { team: EngineTeam; gf: number; ga: number }[] = [
    { team: home, gf: result.homeScore, ga: result.awayScore },
    { team: away, gf: result.awayScore, ga: result.homeScore },
  ];

  for (const { team, gf, ga } of sides) {
    const win = gf > ga, draw = gf === ga;
    const moraleDelta = win ? MORALE_WIN : draw ? MORALE_DRAW : MORALE_LOSS;
    const intensity = 0.8 + (team.tempo / 100) * 0.3 + (team.aggression / 100) * 0.2;
    const all = [...team.starters, ...team.bench];
    const { data: rowsDb } = await admin.from('players')
      .select('id, fitness, morale, form, injury_matches_remaining')
      .in('id', all.map((p) => p.id));
    const dbById = new Map((rowsDb ?? []).map((r) => [r.id, r]));

    for (const p of all) {
      const db = dbById.get(p.id);
      let fitness = Number(db?.fitness ?? 100);
      let morale = Number(db?.morale ?? 75);
      let form = Number(db?.form ?? 6.5);
      let inj = Number(db?.injury_matches_remaining ?? 0);
      const c = result.contributions[p.id];

      // Восстановление за «отдых» между матчами
      inj = Math.max(0, inj - 1);
      fitness = Math.min(100, fitness + FITNESS_RECOVERY);

      if (c) {
        // Играл — усталость по минутам, темпу/прессингу, физике
        const minutesFactor = c.minutes / 90;
        const physicalResistance = 1 - (p.physical - 50) / 200;
        const loss = Math.round(FITNESS_MATCH_LOSS_BASE * minutesFactor * intensity * physicalResistance);
        fitness = Math.max(0, fitness - loss);
        // Мораль: результат + гол/красная
        let md = moraleDelta;
        if (c.goals > 0) md += MORALE_GOAL_BONUS;
        if (c.red > 0) md += MORALE_RED_PENALTY;
        morale = Math.max(0, Math.min(100, morale + md));
        // Форма: скользящая к оценке за матч
        form = Math.max(1, Math.min(10, form * (1 - FORM_WEIGHT_NEW) + c.rating * FORM_WEIGHT_NEW));
      }

      // Новая травма в этом матче
      const isInjured = injuredIds.has(p.id);
      if (isInjured) inj = rollInjuryDuration(rnd);

      await admin.from('players').update({
        fitness, morale, form: Math.round(form * 10) / 10,
        injury_matches_remaining: inj, is_injured: inj > 0,
      }).eq('id', p.id);
    }
  }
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
