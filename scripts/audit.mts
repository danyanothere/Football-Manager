// Аудит живой БД: проверяем, что миграции применены и запросы страниц валидны.
// Запуск: node --env-file=.env.local scripts/audit.mts
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const db = createClient(url, key, { auth: { persistSession: false } });

let fails = 0;
const ok = (m: string) => console.log('  ✅', m);
const bad = (m: string) => { console.log('  ❌', m); fails++; };

async function col(table: string, columns: string) {
  const { error } = await db.from(table).select(columns).limit(1);
  if (error) bad(`${table}(${columns}): ${error.message}`);
  else ok(`${table}(${columns})`);
}

async function main() {
  console.log('\n== Колонки/миграции ==');
  await col('fixtures', 'id, lifecycle, kind, ready_deadline_at, published_at, home_ready_at, away_ready_at, seed, snapshot, status');
  await col('fixture_submissions', 'id, fixture_id, club_id, user_id, is_bot, auto, formation_id, tactics, starters, bench, sub_rules');
  await col('fixture_simulations', 'fixture_id, home_score, away_score, seed, stats, lineups, factors, ratings');
  await col('match_view_states', 'id, fixture_id, user_id, completed_at, skipped_at');
  await col('notifications', 'id, user_id, type, title, body, href, read_at');
  await col('match_challenges', 'id, sender_club_id, recipient_club_id, status, fixture_id');
  await col('players', 'id, position, primary_position, secondary_positions, avatar_url, fitness, morale, form, injury_matches_remaining');
  await col('transactions', 'id, type, amount, fixture_id');
  await col('lineup_slots', 'id, club_id, player_id, slot, is_starter');

  console.log('\n== Детальные позиции (backfill) ==');
  const total = await db.from('players').select('id', { count: 'exact', head: true });
  const nullPos = await db.from('players').select('id', { count: 'exact', head: true }).is('primary_position', null);
  if (nullPos.error) bad('primary_position count: ' + nullPos.error.message);
  else if ((nullPos.count ?? 0) > 0) bad(`primary_position IS NULL у ${nullPos.count} из ${total.count} игроков (бэкфилл 0015 не завершён)`);
  else ok(`primary_position заполнен у всех (${total.count} игроков)`);

  console.log('\n== Клубы и составы ==');
  const { data: clubs, error: cErr } = await db.from('clubs').select('id, name, owner_id, is_bot');
  if (cErr) { bad('clubs: ' + cErr.message); }
  else {
    ok(`клубов: ${clubs!.length} (людей ${clubs!.filter(c => c.owner_id).length}, ботов ${clubs!.filter(c => !c.owner_id).length})`);
    for (const c of clubs!) {
      const { data: ls } = await db.from('lineup_slots').select('slot, is_starter, players(position, primary_position, is_injured)').eq('club_id', c.id);
      const starters = (ls ?? []).filter(r => r.is_starter);
      const gk = starters.some(r => (r.players as { position?: string })?.position === 'GK');
      const dup = new Set((ls ?? []).map(r => (r.players as { position?: string }) && JSON.stringify(r))).size;
      if (starters.length !== 11) bad(`${c.name}: основа ${starters.length}/11`);
      else if (!gk) bad(`${c.name}: нет вратаря в основе`);
      else ok(`${c.name}: XI=11, GK ок`);
      void dup;
    }
  }

  console.log('\n== Дубли в lineup_slots (ломают сохранение) ==');
  const { data: allSlots } = await db.from('lineup_slots').select('club_id, player_id');
  const seen = new Map<string, number>();
  for (const s of allSlots ?? []) { const k = `${s.club_id}|${s.player_id}`; seen.set(k, (seen.get(k) ?? 0) + 1); }
  const dups = [...seen.entries()].filter(([, n]) => n > 1);
  if (dups.length) bad(`дублей (club,player): ${dups.length}`); else ok('дублей нет');

  console.log('\n== Фикстуры по lifecycle ==');
  const { data: fx } = await db.from('fixtures').select('lifecycle');
  const byLc: Record<string, number> = {};
  for (const f of fx ?? []) byLc[f.lifecycle] = (byLc[f.lifecycle] ?? 0) + 1;
  ok('lifecycle: ' + JSON.stringify(byLc));

  console.log('\n== Целостность сыгранных матчей (счёт == события, стата, оценки) ==');
  const { data: pubs } = await db.from('fixtures')
    .select('id, home_club_id, away_club_id, home_score, away_score, snapshot, kind')
    .eq('lifecycle', 'published').order('published_at', { ascending: false }).limit(25);
  let integrityOk = 0;
  for (const f of pubs ?? []) {
    const { data: ev } = await db.from('match_events').select('type, club_id').eq('fixture_id', f.id);
    const goalsH = (ev ?? []).filter(e => e.type === 'goal' && e.club_id === f.home_club_id).length;
    const goalsA = (ev ?? []).filter(e => e.type === 'goal' && e.club_id === f.away_club_id).length;
    const snap = f.snapshot as { stats?: unknown; lineups?: unknown; ratings?: unknown } | null;
    const { data: sim } = await db.from('fixture_simulations').select('home_score, away_score').eq('fixture_id', f.id).maybeSingle();
    const problems: string[] = [];
    if (goalsH !== f.home_score || goalsA !== f.away_score) problems.push(`счёт ${f.home_score}:${f.away_score} ≠ голы ${goalsH}:${goalsA}`);
    if (!snap?.stats) problems.push('нет snapshot.stats');
    if (!snap?.lineups) problems.push('нет snapshot.lineups');
    if (!snap?.ratings) problems.push('нет snapshot.ratings');
    if (sim && (sim.home_score !== f.home_score || sim.away_score !== f.away_score)) problems.push('sim ≠ fixture score');
    if (problems.length) bad(`матч ${f.id.slice(0, 8)}: ${problems.join('; ')}`);
    else integrityOk++;
  }
  ok(`целостных матчей: ${integrityOk}/${(pubs ?? []).length}`);

  console.log('\n== Идемпотентность финансов (нет двойных наград за матч) ==');
  const { data: tx } = await db.from('transactions').select('type, fixture_id, club_id').not('fixture_id', 'is', null);
  const seenTx = new Map<string, number>();
  for (const t of tx ?? []) { const k = `${t.type}|${t.fixture_id}|${t.club_id}`; seenTx.set(k, (seenTx.get(k) ?? 0) + 1); }
  const dupTx = [...seenTx.values()].filter(n => n > 1).length;
  if (dupTx) bad(`двойных транзакций за матч: ${dupTx}`); else ok('двойных наград/расходов за матч нет');

  console.log(`\n== ИТОГ: ${fails === 0 ? 'ВСЁ ОК ✅' : fails + ' проблем(ы) ❌'} ==\n`);
  process.exit(fails === 0 ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(1); });
