// Проверка публикации матча на ЖИВОЙ БД: время и полнота обновления игроков.
// Создаёт временный товарищеский матч двух ботов, публикует его, проверяет,
// затем ВОССТАНАВЛИВАЕТ состояние и статистику игроков и удаляет матч.
// Запуск: node --env-file=.env.local --conditions=react-server --import tsx scripts/publish-smoke.mts
import { createClient } from '@supabase/supabase-js';
import { simulateReadyFixture, publishFixture } from '../src/lib/game/runMatch.ts';
import { ensureAutoSubmission } from '../src/lib/game/submissions.ts';

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const COLS = 'id, fitness, morale, form, injury_matches_remaining, is_injured';

async function main() {
  const { data: bots } = await db.from('clubs').select('id').is('owner_id', null).limit(2);
  const [A, B] = bots!;
  const { data: league } = await db.from('leagues').select('id').limit(1).single();
  const { data: season } = await db.from('seasons').insert({ league_id: league!.id, number: 9998, is_current: false }).select().single();
  const { data: fx } = await db.from('fixtures').insert({
    season_id: season!.id, round: 0, kind: 'friendly', home_club_id: A.id, away_club_id: B.id,
    scheduled_at: new Date().toISOString(), status: 'scheduled', lifecycle: 'scheduled',
  }).select('id, season_id, home_club_id, away_club_id, seed, kind').single();
  const admin = db as never;

  let restore = async () => {};
  try {
    await ensureAutoSubmission(admin, fx!.id, A.id, true);
    await ensureAutoSubmission(admin, fx!.id, B.id, true);
    const { data: subs } = await db.from('fixture_submissions').select('starters, bench').eq('fixture_id', fx!.id);
    const ids = (subs ?? []).flatMap((s) => [...(s.starters as { player_id: string }[]).map((x) => x.player_id), ...(s.bench as string[])]);

    // Копия состояния и статистики — для восстановления
    const { data: before } = await db.from('players').select(COLS).in('id', ids);
    const { data: statsBefore } = await db.from('player_stats').select('*').in('player_id', ids);
    restore = async () => {
      await Promise.all((before ?? []).map((p) => db.from('players').update(p).eq('id', p.id)));
      const had = new Set((statsBefore ?? []).map((s) => s.player_id));
      if (statsBefore?.length) await db.from('player_stats').upsert(statsBefore, { onConflict: 'player_id' });
      const fresh = ids.filter((id) => !had.has(id));
      if (fresh.length) await db.from('player_stats').delete().in('player_id', fresh);
    };

    await simulateReadyFixture(admin, fx as never);
    const t0 = Date.now();
    const ok = await publishFixture(admin, fx!.id);
    const ms = Date.now() - t0;

    const { data: after } = await db.from('players').select(COLS).in('id', ids);
    const prev = new Map((before ?? []).map((p) => [p.id, p]));
    const changed = (after ?? []).filter((p) => JSON.stringify(p) !== JSON.stringify(prev.get(p.id))).length;
    const { data: f } = await db.from('fixtures').select('lifecycle').eq('id', fx!.id).single();
    const { count: statRows } = await db.from('player_stats').select('player_id', { count: 'exact', head: true }).in('player_id', ids);

    console.log(`publishFixture: ${ok ? 'опубликован' : 'НЕ опубликован'}, lifecycle=${f!.lifecycle}, ${ms} мс (отсюда, из Молдовы)`);
    // Сыгравшие = у кого выросло число матчей в статистике. У них состояние обязано измениться
    // (у не выходивших запасных на 100% формы значения законно остаются прежними).
    const { data: statsAfter } = await db.from('player_stats').select('player_id, appearances').in('player_id', ids);
    const prevApp = new Map((statsBefore ?? []).map((s) => [s.player_id, s.appearances]));
    const played = (statsAfter ?? []).filter((s) => s.appearances > (prevApp.get(s.player_id) ?? 0)).map((s) => s.player_id);
    const afterById = new Map((after ?? []).map((p) => [p.id, p]));
    const playedChanged = played.filter((id) => JSON.stringify(afterById.get(id)) !== JSON.stringify(prev.get(id))).length;
    console.log(`игроков в заявках: ${ids.length}, сыграли: ${played.length}, строк статистики: ${statRows}, состояние изменилось всего у: ${changed}`);
    console.log(playedChanged === played.length ? `✅ состояние обновлено у всех ${played.length} сыгравших` : `❌ обновлено ${playedChanged} из ${played.length} сыгравших`);
    const again = await publishFixture(admin, fx!.id);
    console.log(again ? '❌ повторная публикация прошла' : '✅ повторная публикация отклонена (идемпотентно)');
  } finally {
    await restore();
    await db.from('fixtures').delete().eq('id', fx!.id);
    await db.from('seasons').delete().eq('id', season!.id);
    console.log('(состояние игроков и статистика восстановлены, временный матч удалён)');
  }
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
