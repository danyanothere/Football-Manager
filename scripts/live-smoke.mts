// Backend smoke-тест live-сессии на ЖИВОЙ БД (без server-only модулей):
// build teams → createMatchState → сохранить в match_sessions → перечитать из БД
// (reconnect) → продолжить → замена → доиграть → проверить согласованность.
// Запуск: node --env-file=.env.local --import tsx scripts/live-smoke.mts
import { createClient } from '@supabase/supabase-js';
import { createMatchState, stepMatch, applyCommand, simulateToEnd, finalizeData, type MatchEngineState } from '../src/lib/game/liveEngine.ts';
import type { EngineTeam, EnginePlayer } from '../src/lib/game/engine.ts';

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

async function buildTeam(clubId: string): Promise<EngineTeam> {
  const { data: club } = await db.from('clubs').select('name').eq('id', clubId).single();
  const { data: tac } = await db.from('tactics').select('*').eq('club_id', clubId).maybeSingle();
  const { data: ls } = await db.from('lineup_slots').select('slot, is_starter, players(*)').eq('club_id', clubId);
  const toP = (r: { slot: string | null; players: Record<string, number & string> }): EnginePlayer => {
    const p = r.players as unknown as { id: string; first_name: string; last_name: string; position: EnginePlayer['position']; pace: number; shooting: number; passing: number; dribbling: number; defending: number; physical: number; goalkeeping: number; fitness?: number };
    return { id: p.id, name: `${p.first_name} ${p.last_name}`, position: p.position, slot: (r.slot as EnginePlayer['slot']) ?? null, pace: p.pace, shooting: p.shooting, passing: p.passing, dribbling: p.dribbling, defending: p.defending, physical: p.physical, goalkeeping: p.goalkeeping, fitness: p.fitness ?? 100, eff: 1 };
  };
  const rows = (ls ?? []) as unknown as { slot: string | null; is_starter: boolean; players: Record<string, number & string> }[];
  return {
    clubId, name: club!.name, style: (tac?.style ?? 'possession'), defensiveLine: tac?.defensive_line ?? 50, tempo: tac?.tempo ?? 50, aggression: tac?.aggression ?? 50,
    starters: rows.filter((r) => r.is_starter).map(toP), bench: rows.filter((r) => !r.is_starter).map(toP), subRules: [],
  };
}

async function main() {
  const { data: clubs } = await db.from('clubs').select('id, name').is('owner_id', null).limit(2);
  if (!clubs || clubs.length < 2) { console.log('нужно ≥2 бота'); process.exit(1); }
  const [A, B] = clubs;
  const home = await buildTeam(A.id), away = await buildTeam(B.id);
  const fixtureId = '00000000-0000-0000-0000-0000000live1'.slice(0, 36);

  console.log('== 1. Создать состояние + сохранить в БД ==');
  const st = createMatchState(fixtureId, 424242, home, away);
  for (let i = 0; i < 30; i++) stepMatch(st); // до ~30'
  // Сохраняем как реальная сессия сохраняла бы (jsonb round-trip)
  const saved = JSON.parse(JSON.stringify(st));
  console.log(`  минута ${saved.minute}, счёт ${saved.scoreHome}:${saved.scoreAway}, rngCounter ${saved.rngCounter}`);

  console.log('== 2. Reconnect: продолжить из сохранённого состояния ==');
  const reloaded = JSON.parse(JSON.stringify(saved)) as MatchEngineState;
  // Замена своей команды (home) на текущей фазе
  const out = reloaded.home.players.find((p) => p.onField && p.position === 'FWD');
  const inn = reloaded.home.players.find((p) => !p.onField);
  let subOk = false;
  if (out && inn) subOk = applyCommand(reloaded, { type: 'SUBSTITUTE', clubId: A.id, outId: out.id, inId: inn.id }).ok;
  simulateToEnd(reloaded);
  const d = finalizeData(reloaded);

  console.log('== 3. Проверки ==');
  const goalsH = reloaded.events.filter((e) => e.type === 'goal' && e.clubId === A.id).length;
  const check = (name: string, ok: boolean) => console.log(`  ${ok ? '✅' : '❌'} ${name}`);
  check('состояние пережило JSON round-trip и доигралось', reloaded.period === 'FULL');
  check('замена применена', subOk && reloaded.events.some((e) => e.type === 'substitution' && (e.detail as { manual?: boolean })?.manual));
  check('вышедший игрок получил минуты', !!inn && (d.contributions[inn.id]?.minutes ?? 0) > 0);
  check('счёт == голам в событиях', d.homeScore === goalsH);
  check('есть stoppage 45+/90+', reloaded.events.filter((e) => e.type === 'stoppage').length === 2);
  check('у сыгравших есть рейтинг', Object.values(d.ratings).every((r) => r >= 1 && r <= 10));
  console.log(`\n  Финал: ${home.name} ${d.homeScore}:${d.awayScore} ${away.name}, событий ${reloaded.events.length}`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
