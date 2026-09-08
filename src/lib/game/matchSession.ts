// Серверный сервис authoritative live-сессии матча (incremental engine).
// createSession → advanceSession (atomic lock, шаги вперёд) → finalizeSession
// (ровно раз применяет счёт/таблицу/финансы/состояние). Клиент НЕ пишет state.
import 'server-only';
import { randomUUID } from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { loadSubmissions, buildTeamFromSubmission, buildLineupSnapshot, publishFixture } from './runMatch';
import { createMatchState, stepMatch, applyCommand, simulateToEnd, finalizeData, type MatchEngineState } from './liveEngine';
import { LC } from './lifecycle';

type Admin = ReturnType<typeof createAdminClient>;

export type LiveSnapshot = {
  minute: number; period: string; inStoppage: boolean; stoppageMin: number;
  scoreHome: number; scoreAway: number; status: string;
  home: { subsUsed: number; onField: PanelP[]; bench: PanelP[] };
  away: { subsUsed: number; onField: PanelP[]; bench: PanelP[] };
  events: { minute: number; type: string; clubId: string | null; playerId: string | null; text: string; stoppage?: number }[];
};
type PanelP = { id: string; name: string; pos: string; stamina: number; rating: number };

function panel(players: MatchEngineState['home']['players'], onField: boolean): PanelP[] {
  return players.filter((p) => p.onField === onField && !p.injured && !p.red)
    .map((p) => ({ id: p.id, name: p.name.split(' ').slice(-1)[0] || p.name, pos: p.detail, stamina: Math.round(p.stamina), rating: Math.round(p.rating * 10) / 10 }));
}
function snapshot(st: MatchEngineState, status: string): LiveSnapshot {
  return {
    minute: st.minute, period: st.period, inStoppage: st.inStoppage, stoppageMin: st.inStoppage ? st.stoppageElapsed : 0,
    scoreHome: st.scoreHome, scoreAway: st.scoreAway, status,
    home: { subsUsed: st.home.subsUsed, onField: panel(st.home.players, true), bench: panel(st.home.players, false) },
    away: { subsUsed: st.away.subsUsed, onField: panel(st.away.players, true), bench: panel(st.away.players, false) },
    events: st.events.map((e) => ({ minute: e.minute, type: e.type, clubId: e.clubId ?? null, playerId: e.playerId ?? null, text: e.text, stoppage: (e.detail as { stoppage?: number })?.stoppage })),
  };
}

// Создать сессию (если ещё нет). Возвращает текущий снимок.
export async function createSession(admin: Admin, fixtureId: string): Promise<LiveSnapshot | null> {
  const { data: existing } = await admin.from('match_sessions').select('engine_state, status').eq('fixture_id', fixtureId).maybeSingle();
  if (existing) return snapshot(existing.engine_state as MatchEngineState, existing.status);

  const { data: fx } = await admin.from('fixtures').select('seed, home_club_id, away_club_id').eq('id', fixtureId).maybeSingle();
  if (!fx) return null;
  const subs = await loadSubmissions(admin, fixtureId);
  const hs = subs.get(fx.home_club_id), as = subs.get(fx.away_club_id);
  if (!hs || !as) return null;
  const seed = fx.seed ?? Math.floor(Math.random() * 2_000_000_000);
  if (fx.seed == null) await admin.from('fixtures').update({ seed }).eq('id', fixtureId);
  const home = await buildTeamFromSubmission(admin, fx.home_club_id, hs);
  const away = await buildTeamFromSubmission(admin, fx.away_club_id, as);
  const st = createMatchState(fixtureId, seed, home, away);
  await admin.from('match_sessions').upsert({
    fixture_id: fixtureId, status: 'LIVE', minute: 0, period: 'FIRST', engine_state: st, engine_version: 1,
    started_at: new Date().toISOString(), last_advanced_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }, { onConflict: 'fixture_id' });
  // Матч идёт: скрытый результат (для гейта/отчёта consistency)
  await admin.from('fixtures').update({ lifecycle: LC.HIDDEN, status: 'live' }).eq('id', fixtureId);
  return snapshot(st, 'LIVE');
}

// Продвинуть сессию до targetMinute. Атомарный lock — только один advance выигрывает.
export async function advanceSession(admin: Admin, fixtureId: string, targetMinute: number): Promise<LiveSnapshot | null> {
  const nowIso = new Date().toISOString();
  const token = randomUUID();
  const { data: locked } = await admin.from('match_sessions')
    .update({ processing_token: token, processing_until: new Date(Date.now() + 10_000).toISOString() })
    .eq('fixture_id', fixtureId).eq('status', 'LIVE')
    .or(`processing_token.is.null,processing_until.lt.${nowIso}`)
    .select('engine_state').maybeSingle();
  if (!locked) {
    const { data: cur } = await admin.from('match_sessions').select('engine_state, status').eq('fixture_id', fixtureId).maybeSingle();
    return cur ? snapshot(cur.engine_state as MatchEngineState, cur.status) : null;
  }
  const st = locked.engine_state as MatchEngineState;
  const target = Math.max(0, Math.min(90, Math.round(targetMinute)));
  let guard = 0;
  while (st.period !== 'FULL' && (st.minute < target || st.inStoppage) && guard++ < 300) stepMatch(st);
  await admin.from('match_sessions').update({
    engine_state: st, minute: st.minute, period: st.period,
    processing_token: null, processing_until: null, last_advanced_at: nowIso, updated_at: nowIso,
  }).eq('fixture_id', fixtureId);
  return snapshot(st, st.period === 'FULL' ? 'LIVE' : 'LIVE');
}

// Команда менеджера: подготовить замену (применится на следующем шаге).
export async function commandSub(admin: Admin, fixtureId: string, clubId: string, outId: string, inId: string): Promise<{ ok: boolean; error?: string }> {
  const { data: sess } = await admin.from('match_sessions').select('engine_state, status').eq('fixture_id', fixtureId).maybeSingle();
  if (!sess || sess.status !== 'LIVE') return { ok: false, error: 'Матч не идёт.' };
  const st = sess.engine_state as MatchEngineState;
  const res = applyCommand(st, { type: 'SUBSTITUTE', clubId, outId, inId });
  if (!res.ok) return res;
  await admin.from('match_sessions').update({ engine_state: st, updated_at: new Date().toISOString() }).eq('fixture_id', fixtureId);
  return { ok: true };
}

// Финализация: ровно раз. Досчитываем до конца (если надо), пишем результат и
// применяем таблицу/финансы/состояние через идемпотентный publishFixture.
export async function finalizeSession(admin: Admin, fixtureId: string): Promise<boolean> {
  const { data: locked } = await admin.from('match_sessions')
    .update({ status: 'FINALIZING' }).eq('fixture_id', fixtureId).eq('status', 'LIVE')
    .select('engine_state').maybeSingle();
  if (!locked) return false; // уже финализируется/завершён

  const st = locked.engine_state as MatchEngineState;
  if (st.period !== 'FULL') simulateToEnd(st);
  const d = finalizeData(st);

  const { data: fx } = await admin.from('fixtures').select('home_club_id, away_club_id').eq('id', fixtureId).maybeSingle();
  const homeStarters = st.home.players.filter((p) => p.onField).map((p) => ({ name: p.name, slot: p.slot, position: p.position }));
  const awayStarters = st.away.players.filter((p) => p.onField).map((p) => ({ name: p.name, slot: p.slot, position: p.position }));
  const lineups = await buildLineupSnapshot(admin, fx!.home_club_id, fx!.away_club_id, { starters: homeStarters }, { starters: awayStarters });

  await admin.from('fixture_simulations').upsert({
    fixture_id: fixtureId, home_score: d.homeScore, away_score: d.awayScore, seed: st.seed,
    stats: d.stats, lineups, ratings: d.ratings, factors: { contributions: d.contributions }, simulated_at: new Date().toISOString(),
  }, { onConflict: 'fixture_id' });
  await admin.from('match_events').delete().eq('fixture_id', fixtureId);
  await admin.from('match_events').insert(d.events.map((e) => ({
    fixture_id: fixtureId, minute: e.minute, type: e.type, club_id: e.clubId ?? null, player_id: e.playerId ?? null,
    detail: { ...e.detail, text: e.text },
  })));
  await admin.from('fixtures').update({ lifecycle: LC.HIDDEN, status: 'live' }).eq('id', fixtureId);
  await publishFixture(admin, fixtureId); // идемпотентно: таблица/финансы/состояние один раз
  await admin.from('match_sessions').update({ status: 'COMPLETED', finalized_at: new Date().toISOString(), engine_state: st }).eq('fixture_id', fixtureId);
  return true;
}
