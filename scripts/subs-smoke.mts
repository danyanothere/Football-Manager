// Проверка на ЖИВОЙ БД: замены не теряются при одновременных тиках матча.
// Создаёт временный матч двух ботов и LIVE-сессию, гоняет тики параллельно
// с отправкой двух замен, проверяет, что обе дошли, затем удаляет матч.
// Запуск: TSX_TSCONFIG_PATH=scripts/tsconfig.smoke.json node --env-file=.env.local --import tsx scripts/subs-smoke.mts
import { createClient } from '@supabase/supabase-js';
import { createSession, advanceSession, commandSubs } from '../src/lib/game/matchSession.ts';
import { ensureAutoSubmission } from '../src/lib/game/submissions.ts';
import type { MatchEngineState } from '../src/lib/game/liveEngine.ts';

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const admin = db as never;

async function main() {
  const { data: bots } = await db.from('clubs').select('id').is('owner_id', null).limit(2);
  const [A, B] = bots!;
  const { data: league } = await db.from('leagues').select('id').limit(1).single();
  const { data: season } = await db.from('seasons').insert({ league_id: league!.id, number: 9997, is_current: false }).select().single();
  const { data: fx } = await db.from('fixtures').insert({
    season_id: season!.id, round: 0, kind: 'friendly', home_club_id: A.id, away_club_id: B.id,
    scheduled_at: new Date().toISOString(), status: 'scheduled', lifecycle: 'ready',
  }).select('id').single();
  try {
    await ensureAutoSubmission(admin, fx!.id, A.id, true);
    await ensureAutoSubmission(admin, fx!.id, B.id, true);
    await createSession(admin, fx!.id);
    let lost = 0;
    for (let round = 1; round <= 3; round++) {
      // сессия «шла» 3 секунды — тикам есть что считать
      await db.from('match_sessions').update({ last_advanced_at: new Date(Date.now() - 3000).toISOString() }).eq('fixture_id', fx!.id);
      const { data: cur } = await db.from('match_sessions').select('engine_state').eq('fixture_id', fx!.id).single();
      const st = cur!.engine_state as MatchEngineState;
      const field = st.home.players.filter((p) => p.onField && p.position !== 'GK' && !p.injured && !p.red);
      const bench = st.home.players.filter((p) => !p.onField && !p.injured);
      if (bench.length < 2 || st.home.subsUsed > 3) break;
      const pairs = [{ outId: field[0].id, inId: bench[0].id }, { outId: field[1].id, inId: bench[1].id }];
      const before = st.home.subsUsed;
      const [res] = await Promise.all([
        commandSubs(admin, fx!.id, A.id, pairs),
        ...Array.from({ length: 8 }, () => advanceSession(admin, fx!.id)),
      ]);
      // дать ближайшему тику применить очередь
      await db.from('match_sessions').update({ last_advanced_at: new Date(Date.now() - 1500).toISOString() }).eq('fixture_id', fx!.id);
      await advanceSession(admin, fx!.id);
      const { data: after } = await db.from('match_sessions').select('engine_state').eq('fixture_id', fx!.id).single();
      const s2 = after!.engine_state as MatchEngineState;
      const applied = s2.home.subsUsed - before;
      const inOk = pairs.every((p) => s2.home.players.find((x) => x.id === p.inId)?.onField);
      console.log(`раунд ${round}: команда ${res.ok ? 'принята' : 'отклонена: ' + res.error}, применено замен ${applied}/2, вышедшие на поле: ${inOk ? 'да' : 'нет'}`);
      if (!res.ok || applied !== 2 || !inOk) lost++;
    }
    console.log(lost === 0 ? '✅ ни одна замена не потерялась при параллельных тиках' : `❌ потерь: ${lost}`);
  } finally {
    await db.from('fixtures').delete().eq('id', fx!.id);
    await db.from('seasons').delete().eq('id', season!.id);
    console.log('(временный матч и сессия удалены)');
  }
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
