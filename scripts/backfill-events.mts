// Восстановление канонической ленты событий для уже завершённых матчей, у
// которых match_events пуст из-за бага enum 'stoppage' (INSERT падал целиком).
// События берём из authoritative match_sessions.engine_state (оно сохранено),
// пере-считываем finalizeData и пишем в match_events c seq. Голоса НЕ выдумываем:
// если engine_state нет — матч пропускаем и печатаем предупреждение.
//
// Запуск (сначала прогнать миграции 0017/0018!):
//   node --env-file=.env.local --import tsx scripts/backfill-events.mts
import { createClient } from '@supabase/supabase-js';
import { finalizeData, type MatchEngineState } from '../src/lib/game/liveEngine.ts';

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

const ALLOWED = new Set(['kickoff', 'goal', 'shot', 'save', 'yellow_card', 'red_card', 'injury', 'substitution', 'halftime', 'fulltime', 'chance', 'offside', 'foul', 'corner', 'stoppage']);

async function main() {
  const { data: sessions, error } = await db.from('match_sessions').select('fixture_id, engine_state, status');
  if (error) { console.error('Нет доступа к match_sessions:', error.message); process.exit(1); }
  let fixed = 0, ok = 0, missing = 0;

  for (const row of sessions ?? []) {
    const fid = row.fixture_id as string;
    const { count } = await db.from('match_events').select('id', { count: 'exact', head: true }).eq('fixture_id', fid);
    const st = row.engine_state as MatchEngineState | null;
    const { data: fx } = await db.from('fixtures').select('home_score, away_score').eq('id', fid).maybeSingle();

    if ((count ?? 0) > 0) { ok++; continue; } // события уже есть

    if (!st || !st.events?.length) { missing++; console.warn(`⚠ ${fid}: engine_state пуст — хронологию восстановить нельзя (score ${fx?.home_score}:${fx?.away_score})`); continue; }

    const d = finalizeData(st);
    const rows = d.events
      .map((e, i) => ({ i, e }))
      .filter(({ e }) => ALLOWED.has(e.type))
      .map(({ e, i }) => ({ fixture_id: fid, seq: i, minute: e.minute, type: e.type, club_id: e.clubId ?? null, player_id: e.playerId ?? null, detail: { ...(e.detail ?? {}), text: e.text } }));

    await db.from('match_events').delete().eq('fixture_id', fid);
    const { error: insErr } = await db.from('match_events').insert(rows);
    if (insErr) { console.error(`✗ ${fid}: insert failed: ${insErr.message}`); continue; }

    const goals = rows.filter((r) => r.type === 'goal').length;
    console.log(`✓ ${fid}: восстановлено ${rows.length} событий (голов ${goals}, счёт ${st.scoreHome}:${st.scoreAway})`);
    fixed++;
  }
  console.log(`\nИтого: восстановлено ${fixed}, уже были ${ok}, невосстановимо ${missing}.`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
