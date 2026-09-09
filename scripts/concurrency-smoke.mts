// Конкурентность на ЖИВОЙ БД: проверяем реальный CAS таблицы match_sessions.
// Запуск: node --env-file=.env.local --import tsx scripts/concurrency-smoke.mts
import { createClient } from '@supabase/supabase-js';
import { createMatchState, stepMatch, stepsForElapsed, type MatchEngineState } from '../src/lib/game/liveEngine.ts';
import type { EngineTeam, EnginePlayer } from '../src/lib/game/engine.ts';

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
let FX = ''; // реальный fixture id (создаём временный — есть FK match_sessions→fixtures)

async function team(clubId: string): Promise<EngineTeam> {
  const { data: ls } = await db.from('lineup_slots').select('slot, is_starter, players(*)').eq('club_id', clubId);
  const toP = (r: { slot: string | null; players: Record<string, unknown> }): EnginePlayer => {
    const p = r.players as unknown as { id: string; first_name: string; last_name: string; position: EnginePlayer['position']; pace: number; shooting: number; passing: number; dribbling: number; defending: number; physical: number; goalkeeping: number; fitness?: number };
    return { id: p.id, name: `${p.first_name} ${p.last_name}`, position: p.position, slot: (r.slot as EnginePlayer['slot']) ?? null, pace: p.pace, shooting: p.shooting, passing: p.passing, dribbling: p.dribbling, defending: p.defending, physical: p.physical, goalkeeping: p.goalkeeping, fitness: p.fitness ?? 100, eff: 1 };
  };
  const rows = (ls ?? []) as unknown as { slot: string | null; is_starter: boolean; players: Record<string, unknown> }[];
  return { clubId, name: clubId, style: 'possession', defensiveLine: 50, tempo: 50, aggression: 50, starters: rows.filter((r) => r.is_starter).map(toP), bench: rows.filter((r) => !r.is_starter).map(toP), subRules: [] };
}

// РЕАЛЬНЫЙ CAS advance (как в matchSession.advanceSession)
async function advanceOnce(): Promise<number> {
  const now = Date.now(); const token = Math.random().toString(36);
  const { data: locked } = await db.from('match_sessions')
    .update({ processing_token: token, processing_until: new Date(now + 10_000).toISOString() })
    .eq('fixture_id', FX).eq('status', 'LIVE')
    .or(`processing_token.is.null,processing_until.lt.${new Date(now).toISOString()}`)
    .select('engine_state, last_advanced_at').maybeSingle();
  if (!locked) return -1; // lock проиграл
  const st = locked.engine_state as MatchEngineState;
  const { steps, carry } = stepsForElapsed((now - Date.parse(locked.last_advanced_at)) / 1000, st.rate, st.carry);
  st.carry = carry;
  for (let i = 0; i < steps && st.period !== 'FULL'; i++) stepMatch(st);
  await db.from('match_sessions').update({ engine_state: st, minute: st.minute, processing_token: null, processing_until: null, last_advanced_at: new Date().toISOString() }).eq('fixture_id', FX);
  return steps;
}

async function main() {
  const { data: clubs } = await db.from('clubs').select('id').is('owner_id', null).limit(2);
  const [A, B] = clubs!;
  // Временный сезон + фикстура (FK match_sessions→fixtures→seasons)
  let { data: league } = await db.from('leagues').select('id').limit(1).maybeSingle();
  if (!league) { const r = await db.from('leagues').insert({ name: 'tmp' }).select().single(); league = r.data; }
  const { data: season } = await db.from('seasons').insert({ league_id: league!.id, number: 9999, is_current: false }).select().single();
  const { data: fx } = await db.from('fixtures').insert({ season_id: season!.id, round: 0, kind: 'friendly', home_club_id: A.id, away_club_id: B.id, scheduled_at: new Date().toISOString(), status: 'scheduled' }).select().single();
  FX = fx!.id;

  const st = createMatchState(FX, 55555, await team(A.id), await team(B.id));
  st.rate = 1;
  // сессия «началась» 5 секунд назад
  await db.from('match_sessions').insert({ fixture_id: FX, status: 'LIVE', minute: 0, period: 'FIRST', engine_state: st, engine_version: 1, last_advanced_at: new Date(Date.now() - 5000).toISOString() });

  console.log('== A. 10 параллельных advance ==');
  const results = await Promise.all(Array.from({ length: 10 }, () => advanceOnce()));
  const winners = results.filter((r) => r >= 0).length;
  const totalSteps = results.filter((r) => r >= 0).reduce((a, b) => a + b, 0);
  const { data: after } = await db.from('match_sessions').select('minute').eq('fixture_id', FX).maybeSingle();
  console.log(`  победивших lock: ${winners}/10, суммарно шагов: ${totalSteps}, минута: ${after?.minute}`);
  console.log(`  ${totalSteps <= 10 ? '✅' : '❌'} матч НЕ ускорился в 10 раз (шаги ~ по времени, не по числу вызовов)`);

  console.log('== B. 2 параллельных finalize (CAS LIVE→FINALIZING) ==');
  const finalizeOnce = async () => {
    const { data } = await db.from('match_sessions').update({ status: 'FINALIZING' }).eq('fixture_id', FX).eq('status', 'LIVE').select('fixture_id').maybeSingle();
    return !!data;
  };
  const [f1, f2] = await Promise.all([finalizeOnce(), finalizeOnce()]);
  console.log(`  выиграл финализацию: ${[f1, f2].filter(Boolean).length} (должно быть 1)`);
  console.log(`  ${[f1, f2].filter(Boolean).length === 1 ? '✅' : '❌'} finalize ровно один раз`);

  await db.from('fixtures').delete().eq('id', FX); // каскадно удалит сессию
  await db.from('seasons').delete().eq('id', season!.id);
  console.log('\n(временные сезон/фикстура/сессия удалены)');
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
