// Серверный модуль: сборка команд ИЗ SUBMISSIONS, симуляция и разделённая
// персистенция. Матч рассчитывается один раз (simulateReadyFixture →
// simulated_hidden), а таблица/финансы/состояние применяются ровно один раз
// при публикации (publishFixture). Никакой пользовательский запрос не
// симулирует чужой матч — этим управляет только orchestrator/cron.
import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { applyTransaction } from './finance';
import { MATCH_WIN_REWARD, MATCH_DRAW_REWARD, MATCH_LOSS_REWARD } from './economy';
import {
  effectiveMultiplier, rollInjuryDuration,
  FITNESS_MATCH_LOSS_BASE, FITNESS_RECOVERY, LEAGUE_HOME_INCOME, LEAGUE_WAGE_PER_ROUND,
  MORALE_WIN, MORALE_DRAW, MORALE_LOSS, MORALE_GOAL_BONUS, MORALE_RED_PENALTY, FORM_WEIGHT_NEW,
  FRIENDLY_FITNESS_MULTIPLIER, FRIENDLY_INJURY_MULTIPLIER, MAX_SUBSTITUTIONS,
} from './config';
import { type EngineTeam, type EnginePlayer, type SubRule, type MatchResult } from './engine';
import { createMatchState, simulateToEnd, finalizeData, startingEleven } from './liveEngine';

// Замена, запланированная заранее (для precompute/instant): минута + клуб.
type SchedSub = { minute: number; clubId: string; outId: string; inId: string };
import { applyResult, type StandRow } from './standings';
import { SLOT_TO_POS, slotCompatibility } from './positions';
import { LC } from './lifecycle';
import type { PositionType, TacticStyle } from './types';

type Admin = ReturnType<typeof createAdminClient>;

// Разрешённые значения enum event_type (см. миграции 0001/0012/0017).
// Движок эмитит события строго этих типов; список — защита от того, чтобы одно
// неизвестное значение не уронило весь пакетный INSERT (как было со 'stoppage').
const ALLOWED_EVENT_TYPES = new Set([
  'kickoff', 'goal', 'shot', 'save', 'yellow_card', 'red_card', 'injury',
  'substitution', 'halftime', 'fulltime', 'chance', 'offside', 'foul', 'corner', 'stoppage',
]);

type EngineEventLite = { minute: number; type: string; clubId?: string | null; playerId?: string | null; text: string; detail?: Record<string, unknown> };

// Канонично сохранить ленту событий матча: удалить прежние и вставить новые
// с seq (порядок = хронология движка). Возвращает ошибку, если INSERT упал —
// вызывающий обязан не публиковать частичный результат.
export async function persistMatchEvents(admin: Admin, fixtureId: string, events: EngineEventLite[]): Promise<{ ok: boolean; error?: string; skipped: number }> {
  const rows: { fixture_id: string; seq: number; minute: number; type: string; club_id: string | null; player_id: string | null; detail: Record<string, unknown> }[] = [];
  let skipped = 0;
  events.forEach((e, i) => {
    if (!ALLOWED_EVENT_TYPES.has(e.type)) { skipped++; return; } // не роняем весь insert из-за одного будущего типа
    rows.push({
      fixture_id: fixtureId, seq: i, minute: e.minute, type: e.type,
      club_id: e.clubId ?? null, player_id: e.playerId ?? null,
      detail: { ...(e.detail ?? {}), text: e.text },
    });
  });
  await admin.from('match_events').delete().eq('fixture_id', fixtureId);
  if (!rows.length) return { ok: true, skipped };
  const { error } = await admin.from('match_events').insert(rows);
  if (error) return { ok: false, error: error.message, skipped };
  return { ok: true, skipped };
}

export type Snapshot = {
  formation_id: string | null;
  tactics: { style: string; defensive_line: number; tempo: number; aggression: number };
  starters: { player_id: string; slot: string | null }[];
  bench: string[];
  sub_rules: {
    priority: number; condition: SubRule['condition']; minute: number | null;
    out_player_id: string | null; in_player_id: string | null; out_position: PositionType | null;
  }[];
};

type PlayerRow = {
  id: string; first_name: string; last_name: string; position: PositionType; primary_position?: string;
  pace: number; shooting: number; passing: number; dribbling: number;
  defending: number; physical: number; goalkeeping: number;
  fitness?: number; morale?: number; form?: number;
};

// Собрать команду для движка ИЗ SUBMISSION-снимка (а не из живого состава).
export async function buildTeamFromSubmission(admin: Admin, clubId: string, snap: Snapshot): Promise<EngineTeam> {
  const ids = [...snap.starters.map((s) => s.player_id), ...snap.bench];
  const [{ data: club }, { data: players }] = await Promise.all([
    admin.from('clubs').select('name').eq('id', clubId).single(),
    ids.length ? admin.from('players').select('*').in('id', ids) : Promise.resolve({ data: [] }),
  ]);
  const byId = new Map((players ?? []).map((p) => [p.id, p as unknown as PlayerRow]));

  const toEngine = (id: string, slot: string | null, isStarter: boolean): EnginePlayer | null => {
    const p = byId.get(id);
    if (!p) return null;
    const fitness = p.fitness ?? 100, morale = p.morale ?? 75, form = p.form ?? 6.5;
    // Штраф за позицию — по ДЕТАЛЬНОЙ совместимости (slot ↔ primary_position),
    // если она известна; иначе нейтрально. Широкий positionModifier глушим (slotPos=natural).
    const compatFactor = isStarter && slot && p.primary_position ? slotCompatibility(slot, p.primary_position).factor : 1;
    const eff = effectiveMultiplier({ fitness, morale, form, natural: p.position, slotPos: p.position }) * compatFactor;
    return {
      id: p.id, name: `${p.first_name} ${p.last_name}`, position: p.position,
      slot: (slot as EnginePlayer['slot']) ?? null,
      pace: p.pace, shooting: p.shooting, passing: p.passing, dribbling: p.dribbling,
      defending: p.defending, physical: p.physical, goalkeeping: p.goalkeeping,
      fitness, eff,
    };
  };

  const starters = snap.starters.map((s) => toEngine(s.player_id, s.slot, true)).filter(Boolean) as EnginePlayer[];
  const bench = snap.bench
    .map((id) => toEngine(id, null, false))
    .filter((p): p is EnginePlayer => !!p && !(byId.get(p.id) as unknown as { is_injured?: boolean })?.is_injured);

  return {
    clubId,
    name: club!.name,
    style: (snap.tactics.style ?? 'possession') as TacticStyle,
    defensiveLine: snap.tactics.defensive_line ?? 50,
    tempo: snap.tactics.tempo ?? 50,
    aggression: snap.tactics.aggression ?? 50,
    starters, bench,
    subRules: (snap.sub_rules ?? []).map((r): SubRule => ({
      priority: r.priority, condition: r.condition, minute: r.minute ?? null,
      out_player_id: r.out_player_id ?? null, in_player_id: r.in_player_id ?? null,
      out_position: r.out_position ?? null,
    })),
  };
}

type FixtureLite = {
  id: string; season_id: string; home_club_id: string; away_club_id: string;
  seed: number | null; kind?: string;
};

export async function loadSubmissions(admin: Admin, fixtureId: string) {
  const { data } = await admin.from('fixture_submissions')
    .select('club_id, formation_id, tactics, starters, bench, sub_rules').eq('fixture_id', fixtureId);
  return new Map((data ?? []).map((s) => [s.club_id, s as unknown as Snapshot & { club_id: string }]));
}

// Рассчитать матч по submissions и сохранить ПРИВАТНО (simulated_hidden).
// НЕ трогает таблицу/финансы/состояние — это делает publishFixture.
export async function simulateReadyFixture(admin: Admin, fx: FixtureLite): Promise<MatchResult | null> {
  const subs = await loadSubmissions(admin, fx.id);
  const homeSnap = subs.get(fx.home_club_id), awaySnap = subs.get(fx.away_club_id);
  if (!homeSnap || !awaySnap) return null; // не готов — оркестратор должен был создать submissions

  // Сид фиксируем СРАЗУ (до расчёта) — повторный вызов даст тот же матч.
  const seed = fx.seed ?? Math.floor(Math.random() * 2_000_000_000);
  if (fx.seed == null) await admin.from('fixtures').update({ seed }).eq('id', fx.id);

  const home = await buildTeamFromSubmission(admin, fx.home_club_id, homeSnap);
  const away = await buildTeamFromSubmission(admin, fx.away_club_id, awaySnap);
  // ЕДИНЫЙ incremental-движок (тот же, что для live/instant)
  const st = createMatchState(fx.id, seed, home, away);
  simulateToEnd(st);
  const d = finalizeData(st);

  const xi = startingEleven(st);
  const lineups = await buildLineupSnapshot(admin, fx.home_club_id, fx.away_club_id, xi.home, xi.away);
  await admin.from('fixture_simulations').upsert({
    fixture_id: fx.id, home_score: d.homeScore, away_score: d.awayScore,
    seed, stats: d.stats, lineups, ratings: d.ratings,
    factors: { contributions: d.contributions, manualSubs: [] }, simulated_at: new Date().toISOString(),
  }, { onConflict: 'fixture_id' });

  const persisted = await persistMatchEvents(admin, fx.id, d.events);
  if (!persisted.ok) throw new Error(`Не удалось сохранить события матча: ${persisted.error}`);

  await admin.from('fixtures').update({ seed, status: 'live', lifecycle: LC.HIDDEN }).eq('id', fx.id);
  return d as MatchResult;
}

// Ручная замена во время LIVE-просмотра: валидация + пере-симуляция остатка по
// тому же seed (прошлое неизменно, будущее меняется). Возвращает лимит/ошибку.
export async function applyLiveSub(
  admin: Admin, fixtureId: string, clubId: string, minute: number, outId: string, inId: string,
): Promise<{ ok: boolean; error?: string; subsUsed?: number }> {
  const { data: fx } = await admin.from('fixtures')
    .select('seed, home_club_id, away_club_id, season_id, lifecycle').eq('id', fixtureId).maybeSingle();
  if (!fx) return { ok: false, error: 'Матч не найден.' };
  if (fx.lifecycle !== LC.HIDDEN) return { ok: false, error: 'Замены доступны только во время просмотра.' };
  const side: 'home' | 'away' = clubId === fx.home_club_id ? 'home' : clubId === fx.away_club_id ? 'away' : (null as never);
  if (side === null) return { ok: false, error: 'Ваш клуб не участвует в матче.' };

  const subs = await loadSubmissions(admin, fixtureId);
  const snap = subs.get(clubId);
  if (!snap) return { ok: false, error: 'Нет состава.' };

  void side;
  const { data: sim } = await admin.from('fixture_simulations').select('seed, factors').eq('fixture_id', fixtureId).maybeSingle();
  const seed = fx.seed ?? sim?.seed ?? 0;
  const prev = ((sim?.factors as { manualSubs?: SchedSub[] })?.manualSubs ?? []).filter(Boolean);

  // Текущий состав стороны с учётом прежних замен
  const mineSubs = prev.filter((m) => m.clubId === clubId);
  if (mineSubs.length >= MAX_SUBSTITUTIONS) return { ok: false, error: `Лимит замен исчерпан (${MAX_SUBSTITUTIONS}).` };
  const outIds = new Set(mineSubs.map((m) => m.outId));
  const inIds = new Set(mineSubs.map((m) => m.inId));
  const fieldIds = new Set([...snap.starters.map((s) => s.player_id).filter((id) => !outIds.has(id)), ...inIds]);
  if (!fieldIds.has(outId)) return { ok: false, error: 'Этот игрок не на поле.' };
  const benchAvail = new Set(snap.bench.filter((id) => !inIds.has(id)));
  if (!benchAvail.has(inId)) return { ok: false, error: 'Игрок недоступен на замену.' };
  if (outId === inId) return { ok: false, error: 'Нельзя заменить игрока на самого себя.' };
  const { data: inPl } = await admin.from('players').select('is_injured').eq('id', inId).maybeSingle();
  if (inPl?.is_injured) return { ok: false, error: 'Игрок травмирован.' };

  const m = Math.max(1, Math.min(90, Math.round(minute) || 1));
  const manualSubs: SchedSub[] = [...prev, { minute: m, clubId, outId, inId }];

  // Пере-симуляция тем же единым движком с новым списком замен (детерминированно)
  const home = await buildTeamFromSubmission(admin, fx.home_club_id, subs.get(fx.home_club_id)!);
  const away = await buildTeamFromSubmission(admin, fx.away_club_id, subs.get(fx.away_club_id)!);
  const st = createMatchState(fixtureId, seed, home, away);
  simulateToEnd(st, manualSubs);
  const d = finalizeData(st);

  const xi = startingEleven(st);
  const lineups = await buildLineupSnapshot(admin, fx.home_club_id, fx.away_club_id, xi.home, xi.away);
  await admin.from('fixture_simulations').upsert({
    fixture_id: fixtureId, home_score: d.homeScore, away_score: d.awayScore,
    seed, stats: d.stats, lineups, ratings: d.ratings,
    factors: { contributions: d.contributions, manualSubs }, simulated_at: new Date().toISOString(),
  }, { onConflict: 'fixture_id' });
  const persisted = await persistMatchEvents(admin, fixtureId, d.events);
  if (!persisted.ok) return { ok: false, error: `Не удалось сохранить события: ${persisted.error}` };

  return { ok: true, subsUsed: mineSubs.length + 1 };
}

// Опубликовать скрытый матч: атомарный переход simulated_hidden → published.
// Ровно один процесс применяет счёт/таблицу/финансы/состояние.
export async function publishFixture(admin: Admin, fixtureId: string): Promise<boolean> {
  const { data: sim } = await admin.from('fixture_simulations').select('*').eq('fixture_id', fixtureId).maybeSingle();
  if (!sim) return false;

  // Атомарный lock: только если ещё simulated_hidden
  const { data: locked } = await admin.from('fixtures')
    .update({
      lifecycle: LC.PUBLISHED, status: 'finished', published_at: new Date().toISOString(),
      home_score: sim.home_score, away_score: sim.away_score,
      snapshot: { stats: sim.stats, lineups: sim.lineups, ratings: sim.ratings },
    })
    .eq('id', fixtureId).eq('lifecycle', LC.HIDDEN)
    .select('id, season_id, home_club_id, away_club_id, kind').maybeSingle();
  if (!locked) return false; // уже опубликован другим воркером

  const friendly = locked.kind === 'friendly';
  const homeId = locked.home_club_id, awayId = locked.away_club_id;

  // Таблица, финансы и статистика/состояние игроков пишут в разные таблицы —
  // выполняем параллельно (раньше шли друг за другом).
  const standings = async () => {
    // Таблица (идемпотентно — один раз на матч благодаря lifecycle-lock)
    const { data: rows } = await admin.from('season_clubs')
      .select('*').eq('season_id', locked.season_id).in('club_id', [homeId, awayId]);
    const cur = new Map((rows ?? []).map((r) => [r.club_id, r as StandRow]));
    const row = (clubId: string, gf: number, ga: number) => ({ season_id: locked.season_id, ...applyResult(cur.get(clubId), clubId, gf, ga) });
    await admin.from('season_clubs').upsert(
      [row(homeId, sim.home_score, sim.away_score), row(awayId, sim.away_score, sim.home_score)],
      { onConflict: 'season_id,club_id' },
    );
  };
  const finance = async () => {
    // Финансы (идемпотентно через fixture_id) — только клубам-людям
    const { data: cl } = await admin.from('clubs').select('id, owner_id').in('id', [homeId, awayId]);
    // Разные клубы — параллельно; операции одного клуба — по очереди
    // (applyTransaction читает и пишет бюджет, параллельно было бы гонкой).
    await Promise.all((cl ?? []).filter((c) => c.owner_id).map(async (c) => {
      const gf = c.id === homeId ? sim.home_score : sim.away_score;
      const ga = c.id === homeId ? sim.away_score : sim.home_score;
      const reward = gf > ga ? MATCH_WIN_REWARD : gf === ga ? MATCH_DRAW_REWARD : MATCH_LOSS_REWARD;
      const label = gf > ga ? 'Победа в матче' : gf === ga ? 'Ничья в матче' : 'Поражение в матче';
      await applyTransaction(admin, c.id, reward, 'MATCH_REWARD', label, fixtureId);
      if (c.id === homeId) await applyTransaction(admin, c.id, LEAGUE_HOME_INCOME, 'MATCH_INCOME', 'Доход с домашнего матча', fixtureId);
      await applyTransaction(admin, c.id, -LEAGUE_WAGE_PER_ROUND, 'WAGES', 'Зарплаты за тур', fixtureId);
    }));
  };
  await Promise.all([
    friendly ? null : standings(),
    friendly ? null : finance(),
    applyMatchAftermath(admin, fixtureId, homeId, awayId, sim, friendly),
  ]);
  return true;
}

type Contribution = MatchResult['contributions'][string];
type SimRow = {
  seed: number; home_score: number; away_score: number;
  factors: { contributions?: Record<string, Contribution> } | null;
};

// Применить статистику и состояние игроков ПО СОХРАНЁННОЙ симуляции.
// Движок повторно НЕ запускается — счёт/статы/состояние всегда согласованы.
async function applyMatchAftermath(
  admin: Admin, fixtureId: string, homeId: string, awayId: string, sim: SimRow, friendly: boolean,
) {
  const contributions = sim.factors?.contributions ?? {};
  const ids = Object.keys(contributions);
  if (!ids.length) return;

  // Накопительная статистика игроков
  const stats = async () => {
    const { data: existing } = await admin.from('player_stats').select('*').in('player_id', ids);
    const prevMap = new Map((existing ?? []).map((s) => [s.player_id, s]));
    await admin.from('player_stats').upsert(ids.map((id) => {
      const c = contributions[id]; const p = prevMap.get(id);
      return {
        player_id: id,
        appearances: (p?.appearances ?? 0) + 1, minutes: (p?.minutes ?? 0) + c.minutes,
        goals: (p?.goals ?? 0) + c.goals, assists: (p?.assists ?? 0) + c.assists,
        yellow_cards: (p?.yellow_cards ?? 0) + c.yellow, red_cards: (p?.red_cards ?? 0) + c.red,
        clean_sheets: (p?.clean_sheets ?? 0) + c.cleanSheet,
        rating_sum: Number(p?.rating_sum ?? 0) + c.rating, rating_count: (p?.rating_count ?? 0) + 1,
        updated_at: new Date().toISOString(),
      };
    }), { onConflict: 'player_id' });
  };
  // Статистика (player_stats) и состояние (players) — разные таблицы, параллельно.
  await Promise.all([
    stats(),
    applyPlayerConditions(admin, fixtureId, homeId, awayId, sim, friendly)
      .catch((e) => console.error('player condition update skipped (run migration 0010?):', e)),
  ]);
}

// Обновить fitness/morale/form/травмы по сохранённым составам и вкладам.
async function applyPlayerConditions(
  admin: Admin, fixtureId: string, homeId: string, awayId: string, sim: SimRow, friendly: boolean,
) {
  const contributions = sim.factors?.contributions ?? {};
  const [subs, { data: injEv }] = await Promise.all([
    loadSubmissions(admin, fixtureId),
    admin.from('match_events').select('player_id').eq('fixture_id', fixtureId).eq('type', 'injury'),
  ]);
  const seed = sim.seed;
  const rnd = (() => { let a = (seed ^ 0x9e3779b9) >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
  const fitMul = friendly ? FRIENDLY_FITNESS_MULTIPLIER : 1;
  const injMul = friendly ? FRIENDLY_INJURY_MULTIPLIER : 1;

  const injuredIds = new Set((injEv ?? []).map((e) => e.player_id).filter(Boolean) as string[]);

  const sides: { clubId: string; gf: number; ga: number }[] = [
    { clubId: homeId, gf: sim.home_score, ga: sim.away_score },
    { clubId: awayId, gf: sim.away_score, ga: sim.home_score },
  ];

  // Все игроки обеих команд — одним запросом.
  const allIds = sides.flatMap(({ clubId }) => { const sn = subs.get(clubId); return sn ? [...sn.starters.map((s) => s.player_id), ...sn.bench] : []; });
  const { data: rowsDb } = allIds.length
    ? await admin.from('players').select('id, physical, fitness, morale, form, injury_matches_remaining').in('id', allIds)
    : { data: [] };
  const dbById = new Map((rowsDb ?? []).map((r) => [r.id, r]));

  // Сначала считаем обновления В ИСХОДНОМ ПОРЯДКЕ (порядок вызовов rnd для травм
  // должен сохраниться — результат детерминирован), затем пишем параллельно.
  const updates: { id: string; fitness: number; morale: number; form: number; inj: number }[] = [];
  for (const { clubId, gf, ga } of sides) {
    const snap = subs.get(clubId);
    if (!snap) continue;
    const playerIds = [...snap.starters.map((s) => s.player_id), ...snap.bench];
    const win = gf > ga, draw = gf === ga;
    const moraleDelta = win ? MORALE_WIN : draw ? MORALE_DRAW : MORALE_LOSS;
    const tempo = snap.tactics?.tempo ?? 50, aggression = snap.tactics?.aggression ?? 50;
    const intensity = 0.8 + (tempo / 100) * 0.3 + (aggression / 100) * 0.2;

    for (const id of playerIds) {
      const db = dbById.get(id);
      let fitness = Number(db?.fitness ?? 100);
      let morale = Number(db?.morale ?? 75);
      let form = Number(db?.form ?? 6.5);
      let inj = Number(db?.injury_matches_remaining ?? 0);
      const physical = Number(db?.physical ?? 50);
      const c = contributions[id];

      inj = Math.max(0, inj - 1);
      fitness = Math.min(100, fitness + FITNESS_RECOVERY);

      if (c) {
        const minutesFactor = c.minutes / 90;
        const physicalResistance = 1 - (physical - 50) / 200;
        const loss = Math.round(FITNESS_MATCH_LOSS_BASE * minutesFactor * intensity * physicalResistance * fitMul);
        fitness = Math.max(0, fitness - loss);
        let md = friendly ? Math.round(moraleDelta / 2) : moraleDelta;
        if (c.goals > 0) md += MORALE_GOAL_BONUS;
        if (c.red > 0) md += MORALE_RED_PENALTY;
        morale = Math.max(0, Math.min(100, morale + md));
        form = Math.max(1, Math.min(10, form * (1 - FORM_WEIGHT_NEW) + c.rating * FORM_WEIGHT_NEW));
      }

      if (injuredIds.has(id) && injMul > 0) inj = rollInjuryDuration(rnd);

      updates.push({ id, fitness, morale, form, inj });
    }
  }

  await runLimited(updates.map((u) => () => admin.from('players').update({
    fitness: u.fitness, morale: u.morale, form: Math.round(u.form * 10) / 10,
    injury_matches_remaining: u.inj, is_injured: u.inj > 0,
  }).eq('id', u.id)), 10);
}

// Выполнить задачи параллельно, не больше limit одновременно.
async function runLimited<T>(tasks: (() => PromiseLike<T>)[], limit: number): Promise<T[]> {
  const out: T[] = new Array(tasks.length);
  let next = 0;
  const worker = async () => { while (next < tasks.length) { const i = next++; out[i] = await tasks[i](); } };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return out;
}

// Собрать позиционированные составы (name + x,y) из схем клубов
export async function buildLineupSnapshot(
  admin: Admin, homeId: string, awayId: string,
  home: { starters: { name: string; slot: string | null; position: string }[] },
  away: { starters: { name: string; slot: string | null; position: string }[] },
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

  const positioned = (clubId: string, starters: { name: string; slot: string | null; position: string }[]) => {
    const slots = slotsByForm.get(formIdByClub.get(clubId) ?? '4-4-2') ?? [];
    const custom = customByClub.get(clubId) ?? {};
    const used = new Set<number>();
    return slots.map((s) => {
      const need = s.pos ?? SLOT_TO_POS[s.slot] ?? 'MID';
      // 1) точное совпадение по тактическому слоту (детальная позиция);
      // 2) по группе позиции; 3) любой свободный игрок.
      let idx = starters.findIndex((x, i) => !used.has(i) && x.slot === s.slot);
      if (idx === -1) idx = starters.findIndex((x, i) => !used.has(i) && (SLOT_TO_POS[x.slot ?? ''] ?? x.position) === need);
      if (idx === -1) idx = starters.findIndex((_, i) => !used.has(i));
      if (idx >= 0) used.add(idx);
      const p = idx >= 0 ? starters[idx] : undefined;
      const c = custom[s.slot] ?? { x: s.x, y: s.y };
      // Показываем сыгранную ДЕТАЛЬНУЮ позицию (slot), не общую группу.
      return { name: (p?.name ?? '').trim().split(/\s+/).slice(-1)[0] || '', x: c.x, y: c.y, position: (p?.slot ?? s.slot) as string };
    });
  };

  return {
    home: { players: positioned(homeId, home.starters) },
    away: { players: positioned(awayId, away.starters) },
  };
}
