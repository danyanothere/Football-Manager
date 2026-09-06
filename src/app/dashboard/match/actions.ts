'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { generateSquad } from '@/lib/game/generate';
import { simulateMatch, type EngineTeam, type EnginePlayer, type SubRule } from '@/lib/game/engine';
import type { PositionType, TacticStyle } from '@/lib/game/types';

// Собрать состав команды (стартеры/скамейка/правила) для движка
async function buildTeam(
  admin: ReturnType<typeof createAdminClient>,
  clubId: string
): Promise<EngineTeam> {
  const { data: club } = await admin.from('clubs').select('*').eq('id', clubId).single();
  const { data: tactics } = await admin.from('tactics').select('*').eq('club_id', clubId).maybeSingle();
  const { data: lineup } = await admin
    .from('lineup_slots')
    .select('slot, is_starter, players(*)')
    .eq('club_id', clubId);
  const { data: rules } = await admin.from('sub_rules').select('*').eq('club_id', clubId).eq('is_active', true);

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

  const starters = (lineup ?? []).filter((l) => l.is_starter).map(toEngine);
  const bench = (lineup ?? []).filter((l) => !l.is_starter).map(toEngine);

  const subRules: SubRule[] = (rules ?? []).map((r) => ({
    priority: r.priority, condition: r.condition, minute: r.minute,
    out_player_id: r.out_player_id, in_player_id: r.in_player_id, out_position: r.out_position,
  }));

  return {
    clubId,
    name: club!.name,
    style: (tactics?.style ?? 'possession') as TacticStyle,
    defensiveLine: tactics?.defensive_line ?? 50,
    tempo: tactics?.tempo ?? 50,
    aggression: tactics?.aggression ?? 50,
    starters, bench, subRules,
  };
}

// Создать клуб-бота с составом, тактикой и расстановкой
async function createBotClub(admin: ReturnType<typeof createAdminClient>) {
  const names = ['ФК Волки', 'Атлетико Сити', 'Динамо Порт', 'Реал Гавань', 'Спартак Юг', 'Барс Норд'];
  const name = names[Math.floor(Math.random() * names.length)];
  const short = name.split(' ')[1]?.slice(0, 3).toUpperCase() ?? 'BOT';

  const { data: club } = await admin.from('clubs')
    .insert({ owner_id: null, is_bot: true, name, short_name: short, primary_color: '#f59e0b', secondary_color: '#111827' })
    .select().single();

  const squad = generateSquad().map((p) => ({ ...p, club_id: club!.id }));
  const { data: players } = await admin.from('players').insert(squad).select();
  await admin.from('tactics').insert({ club_id: club!.id, formation_id: '4-4-2', style: 'quick_attack' });

  // Стартовые 11 + скамейка (как при создании клуба)
  const starterSlots = ['GK', 'RB', 'RCB', 'LCB', 'LB', 'RM', 'RCM', 'LCM', 'LM', 'RST', 'LST'];
  const slotPos: Record<string, PositionType> = {
    GK: 'GK', RB: 'DEF', RCB: 'DEF', LCB: 'DEF', LB: 'DEF',
    RM: 'MID', RCM: 'MID', LCM: 'MID', LM: 'MID', RST: 'FWD', LST: 'FWD',
  };
  const used = new Set<string>();
  const lineup: { club_id: string; player_id: string; slot: string | null; is_starter: boolean; order_no: number }[] = [];
  for (const slot of starterSlots) {
    const p = (players ?? []).find((pl) => pl.position === slotPos[slot] && !used.has(pl.id));
    if (p) { used.add(p.id); lineup.push({ club_id: club!.id, player_id: p.id, slot, is_starter: true, order_no: 0 }); }
  }
  let bench = 0;
  for (const p of players ?? []) if (!used.has(p.id)) lineup.push({ club_id: club!.id, player_id: p.id, slot: null, is_starter: false, order_no: bench++ });
  await admin.from('lineup_slots').insert(lineup);

  return club!.id;
}

// Гарантировать наличие лиги + сезона (для fixtures.season_id)
async function ensureSeason(admin: ReturnType<typeof createAdminClient>): Promise<string> {
  const { data: existing } = await admin.from('seasons').select('id').eq('is_current', true).maybeSingle();
  if (existing) return existing.id;
  const { data: league } = await admin.from('leagues').insert({ name: 'Товарищеская лига' }).select().single();
  const { data: season } = await admin.from('seasons').insert({ league_id: league!.id, number: 1, is_current: true }).select().single();
  return season!.id;
}

export async function playFriendly() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: myClub } = await supabase.from('clubs').select('id').eq('owner_id', user.id).maybeSingle();
  if (!myClub) redirect('/dashboard');

  const admin = createAdminClient();

  // Соперник: существующий бот или создаём нового
  let { data: bot } = await admin.from('clubs').select('id').eq('is_bot', true).limit(1).maybeSingle();
  if (!bot) {
    const botId = await createBotClub(admin);
    bot = { id: botId };
  }

  const seasonId = await ensureSeason(admin);
  const seed = Math.floor(Math.random() * 2_000_000_000);

  const homeTeam = await buildTeam(admin, myClub.id);
  const awayTeam = await buildTeam(admin, bot.id);

  const result = simulateMatch(homeTeam, awayTeam, seed);

  // 1. Фикстура
  const { data: fixture } = await admin.from('fixtures').insert({
    season_id: seasonId,
    round: 1,
    home_club_id: myClub.id,
    away_club_id: bot.id,
    scheduled_at: new Date().toISOString(),
    status: 'finished',
    home_score: result.homeScore,
    away_score: result.awayScore,
    seed,
    snapshot: { stats: result.stats },
  }).select().single();

  // 2. События матча
  const eventRows = result.events.map((e) => ({
    fixture_id: fixture!.id,
    minute: e.minute,
    type: e.type,
    club_id: e.clubId ?? null,
    player_id: e.playerId ?? null,
    detail: { ...e.detail, text: e.text },
  }));
  await admin.from('match_events').insert(eventRows);

  // 3. Обновление статистики игроков (накопительно)
  const ids = Object.keys(result.contributions);
  const { data: existingStats } = await admin.from('player_stats').select('*').in('player_id', ids);
  const statMap = new Map((existingStats ?? []).map((s) => [s.player_id, s]));
  const upserts = ids.map((id) => {
    const c = result.contributions[id];
    const prev = statMap.get(id);
    return {
      player_id: id,
      appearances: (prev?.appearances ?? 0) + 1,
      minutes: (prev?.minutes ?? 0) + c.minutes,
      goals: (prev?.goals ?? 0) + c.goals,
      assists: (prev?.assists ?? 0) + c.assists,
      yellow_cards: (prev?.yellow_cards ?? 0) + c.yellow,
      red_cards: (prev?.red_cards ?? 0) + c.red,
      clean_sheets: (prev?.clean_sheets ?? 0) + c.cleanSheet,
      rating_sum: Number(prev?.rating_sum ?? 0) + c.rating,
      rating_count: (prev?.rating_count ?? 0) + 1,
      updated_at: new Date().toISOString(),
    };
  });
  await admin.from('player_stats').upsert(upserts, { onConflict: 'player_id' });

  redirect(`/dashboard/match/${fixture!.id}`);
}
