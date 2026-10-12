// Серверный модуль лиги: сезоны, клубы-боты, генерация расписания.
import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { applyTransaction } from './finance';
import { seasonPrize, STARTER_QUALITY_RANGE, STARTER_FILLER_RANGE } from './economy';
import type { PositionType } from './types';

type Admin = ReturnType<typeof createAdminClient>;

// Валидные коды из ENUM slot_code (иначе вставка в lineup_slots падает)
const STARTER_SLOTS = ['GK', 'RB', 'RCB', 'LCB', 'LB', 'RM', 'RCM', 'LCM', 'LM', 'RST', 'LST'];
const SLOT_POS: Record<string, PositionType> = {
  GK: 'GK', RB: 'DEF', RCB: 'DEF', LCB: 'DEF', LB: 'DEF',
  RM: 'MID', RCM: 'MID', LCM: 'MID', LM: 'MID', RST: 'FWD', LST: 'FWD',
};

// Набрать СКРОМНЫЙ стартовый состав (20 игроков) из реальных свободных агентов:
// несколько «качественных» + филлеры, чтобы состав стоил ~€30M, а не €600M.
// Сбалансированный ростер по ДЕТАЛЬНЫМ позициям (есть и LB, и RB, и нападающие).
const DETAILED_PLAN: { pos: string; group: PositionType; n: number }[] = [
  { pos: 'GK', group: 'GK', n: 2 },
  { pos: 'CB', group: 'DEF', n: 3 }, { pos: 'LB', group: 'DEF', n: 1 }, { pos: 'RB', group: 'DEF', n: 1 },
  { pos: 'CDM', group: 'MID', n: 1 }, { pos: 'CM', group: 'MID', n: 3 }, { pos: 'CAM', group: 'MID', n: 1 },
  { pos: 'LW', group: 'FWD', n: 1 }, { pos: 'RW', group: 'FWD', n: 1 }, { pos: 'ST', group: 'FWD', n: 2 }, { pos: 'CF', group: 'FWD', n: 1 },
];

export async function claimRealSquad(admin: Admin, clubId: string) {
  const chosen: { id: string; position: PositionType }[] = [];
  const used = new Set<string>();
  const shuffle = <T,>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // Набор по детальной позиции (в разумной ценовой вилке), с фолбэком на группу.
  async function pickDetailed(pos: string, group: PositionType, n: number) {
    if (n <= 0) return;
    const lo = STARTER_FILLER_RANGE[0], hi = STARTER_QUALITY_RANGE[1];
    const byDetail = await admin.from('players').select('id, position, primary_position')
      .is('club_id', null).eq('primary_position', pos)
      .gte('market_value', lo).lte('market_value', hi)
      .order('market_value', { ascending: false }).limit(80);
    let pool = (byDetail.data ?? []).filter((p) => !used.has(p.id));
    if (pool.length < n) {
      // Фолбэк: любая позиция той же широкой группы
      const byGroup = await admin.from('players').select('id, position, primary_position')
        .is('club_id', null).eq('position', group)
        .gte('market_value', lo).lte('market_value', hi)
        .order('market_value', { ascending: false }).limit(120);
      pool = [...pool, ...(byGroup.data ?? []).filter((p) => !used.has(p.id) && !pool.some((x) => x.id === p.id))];
    }
    shuffle(pool);
    for (const p of pool.slice(0, n)) { used.add(p.id); chosen.push({ id: p.id, position: p.position as PositionType }); }
  }

  for (const line of DETAILED_PLAN) await pickDetailed(line.pos, line.group, line.n);

  // Добор до 20 любыми свободными агентами в вилке
  if (chosen.length < 20) {
    const { data: extra } = await admin.from('players').select('id, position')
      .is('club_id', null).gte('market_value', STARTER_FILLER_RANGE[0]).lte('market_value', STARTER_QUALITY_RANGE[1])
      .order('market_value', { ascending: false }).limit(200);
    for (const p of shuffle((extra ?? []).filter((x) => !used.has(x.id)))) {
      if (chosen.length >= 20) break;
      used.add(p.id); chosen.push({ id: p.id, position: p.position as PositionType });
    }
  }

  if (chosen.length) {
    await admin.from('players').update({ club_id: clubId }).in('id', chosen.map((c) => c.id));
  }

  // Расстановка: основа по слотам, остальные на скамейку
  const usedL = new Set<string>();
  const lineup: { club_id: string; player_id: string; slot: string | null; is_starter: boolean; order_no: number }[] = [];
  for (const slot of STARTER_SLOTS) {
    const need = SLOT_POS[slot];
    const p = chosen.find((c) => c.position === need && !usedL.has(c.id));
    if (p) { usedL.add(p.id); lineup.push({ club_id: clubId, player_id: p.id, slot, is_starter: true, order_no: 0 }); }
  }
  let bench = 0;
  for (const c of chosen) if (!usedL.has(c.id)) lineup.push({ club_id: clubId, player_id: c.id, slot: null, is_starter: false, order_no: bench++ });
  if (lineup.length) await admin.from('lineup_slots').insert(lineup);
}

// Гарантировать расстановку: если есть игроки, но нет основы — собрать XI + скамейку.
export async function ensureLineup(admin: Admin, clubId: string) {
  // Игроки и текущая расстановка — независимы, читаем параллельно.
  const [{ data: initialPlayers }, { data: slots }] = await Promise.all([
    admin.from('players').select('id, position, is_injured').eq('club_id', clubId),
    admin.from('lineup_slots').select('player_id, is_starter').eq('club_id', clubId),
  ]);
  let players = initialPlayers;
  if (!players || players.length === 0) return;

  // Нет вратаря в клубе — добираем реального свободного вратаря
  if (!players.some((p) => p.position === 'GK')) {
    const { data: gk } = await admin.from('players').select('id, position, is_injured').is('club_id', null).eq('position', 'GK').order('market_value', { ascending: true }).limit(1);
    if (gk?.[0]) { await admin.from('players').update({ club_id: clubId }).eq('id', gk[0].id); players = [...players, gk[0]]; }
  }

  const starterIds = new Set((slots ?? []).filter((s) => s.is_starter).map((s) => s.player_id));
  const starters = starterIds.size;
  const startersHaveGK = players.some((p) => p.position === 'GK' && starterIds.has(p.id));
  const startersHaveInjured = players.some((p) => p.is_injured && starterIds.has(p.id));
  // Всё в порядке: 11 в основе, вратарь на месте, никто из основы не травмирован
  if (starters >= 11 && startersHaveGK && !startersHaveInjured) return;

  await admin.from('lineup_slots').delete().eq('club_id', clubId);
  const used = new Set<string>();
  const healthy = players.filter((p) => !p.is_injured);
  const lineup: { club_id: string; player_id: string; slot: string | null; is_starter: boolean; order_no: number }[] = [];
  for (const slot of STARTER_SLOTS) {
    const need = SLOT_POS[slot];
    // В основу — только здоровые; если позиции не хватает, берём любого здорового
    const p = healthy.find((pl) => pl.position === need && !used.has(pl.id))
      ?? healthy.find((pl) => !used.has(pl.id));
    if (p) { used.add(p.id); lineup.push({ club_id: clubId, player_id: p.id, slot, is_starter: true, order_no: 0 }); }
  }
  let bench = 0;
  for (const p of players) if (!used.has(p.id)) lineup.push({ club_id: clubId, player_id: p.id, slot: null, is_starter: false, order_no: bench++ });
  if (lineup.length) await admin.from('lineup_slots').insert(lineup);
}

// Гарантировать текущий сезон (создаёт лигу+сезон при отсутствии).
// created=true, если сезон был только что создан (для выплаты спонсора).
export async function ensureSeason(admin: Admin): Promise<{ id: string; created: boolean; number: number }> {
  const { data: existing } = await admin.from('seasons').select('id, number').eq('is_current', true).maybeSingle();
  if (existing) return { id: existing.id, created: false, number: existing.number };
  // Номер следующего сезона
  const { data: last } = await admin.from('seasons').select('number').order('number', { ascending: false }).limit(1).maybeSingle();
  const number = (last?.number ?? 0) + 1;
  let leagueId: string;
  const { data: anyLeague } = await admin.from('leagues').select('id').limit(1).maybeSingle();
  if (anyLeague) leagueId = anyLeague.id;
  else { const { data: league } = await admin.from('leagues').insert({ name: 'Лига менеджеров' }).select().single(); leagueId = league!.id; }
  const { data: season } = await admin.from('seasons').insert({ league_id: leagueId, number, is_current: true }).select().single();
  return { id: season!.id, created: true, number };
}

// Если все матчи сезона сыграны — начислить призовые и закрыть сезон.
export async function awardSeasonIfComplete(admin: Admin) {
  const { data: season } = await admin.from('seasons').select('id, number').eq('is_current', true).maybeSingle();
  if (!season) return;
  // Сезон завершён только когда ВСЕ фикстуры опубликованы (терминальны).
  const { count: pending } = await admin.from('fixtures').select('id', { count: 'exact', head: true })
    .eq('season_id', season.id).not('lifecycle', 'in', '(published,cancelled)');
  const { count: published } = await admin.from('fixtures').select('id', { count: 'exact', head: true })
    .eq('season_id', season.id).eq('lifecycle', 'published');
  if ((pending ?? 0) > 0 || (published ?? 0) === 0) return; // сезон ещё идёт

  const { data: rows } = await admin.from('season_clubs').select('*').eq('season_id', season.id);
  const table = [...(rows ?? [])].sort((a, b) => b.points - a.points || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
  for (let i = 0; i < table.length; i++) {
    const { data: club } = await admin.from('clubs').select('owner_id').eq('id', table[i].club_id).maybeSingle();
    if (!club?.owner_id) continue; // призовые только клубам игроков
    const prize = seasonPrize(i + 1);
    await applyTransaction(admin, table[i].club_id, prize, 'SEASON_REWARD', `Призовые за ${i + 1} место (сезон ${season.number})`);
  }
  await admin.from('seasons').update({ is_current: false }).eq('id', season.id);
}

const BOT_NAMES = ['ФК Волки', 'Атлетико Сити', 'Динамо Порт', 'Реал Гавань', 'Спартак Юг', 'Барс Норд', 'Олимп Вест', 'Торпедо Ист'];

// Создать клуб-бот с составом, тактикой и расстановкой. Возвращает id.
export async function createBotClub(admin: Admin, nameHint?: string): Promise<string> {
  const name = nameHint ?? BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)];
  const short = (name.split(' ')[1] ?? name).slice(0, 3).toUpperCase();

  const palette = [['#f59e0b', '#111827'], ['#45a3ff', '#0b1220'], ['#ff6374', '#160a0d'], ['#a78bfa', '#160f24'], ['#22d3ee', '#07171a']];
  const [primary, secondary] = palette[Math.floor(Math.random() * palette.length)];
  const { data: club } = await admin.from('clubs')
    .insert({ owner_id: null, is_bot: true, name, short_name: short, primary_color: primary, secondary_color: secondary })
    .select().single();

  await admin.from('tactics').insert({ club_id: club!.id, formation_id: '4-4-2', style: 'quick_attack' });
  await claimRealSquad(admin, club!.id); // состав из реальных игроков

  return club!.id;
}

// Сгенерировать круговое расписание сезона (каждый с каждым).
// Матчи ставятся в будущее с интервалом intervalMinutes — их запустит cron.
export async function generateSchedule(admin: Admin, opts?: { minBots?: number; intervalMinutes?: number }) {
  const minBots = opts?.minBots ?? 4;
  const intervalMinutes = opts?.intervalMinutes ?? 10;
  const seasonId = (await ensureSeason(admin)).id;

  // Добираем ботов до нужного количества клубов
  const { data: clubs } = await admin.from('clubs').select('id, is_bot');
  const botCount = (clubs ?? []).filter((c) => c.is_bot).length;
  const humanCount = (clubs ?? []).filter((c) => !c.is_bot).length;
  const needBots = Math.max(0, minBots - botCount);
  for (let i = 0; i < needBots; i++) await createBotClub(admin, BOT_NAMES[i % BOT_NAMES.length]);

  const { data: allClubs } = await admin.from('clubs').select('id');
  const ids = (allClubs ?? []).map((c) => c.id);
  if (ids.length < 2) return { fixtures: 0 };

  // Все зарегистрированные в сезоне (для таблицы)
  await admin.from('season_clubs').upsert(
    ids.map((club_id) => ({ season_id: seasonId, club_id })),
    { onConflict: 'season_id,club_id', ignoreDuplicates: true }
  );

  // Удаляем старые незапущенные фикстуры этого сезона (пере-генерация)
  await admin.from('fixtures').delete().eq('season_id', seasonId).eq('status', 'scheduled');

  // Круговой турнир (round-robin) — алгоритм «карусели»
  const teams = [...ids];
  if (teams.length % 2 === 1) teams.push('BYE');
  const n = teams.length;
  const rounds = n - 1;
  const half = n / 2;
  const start = Date.now();
  const fixtures: { season_id: string; round: number; home_club_id: string; away_club_id: string; scheduled_at: string; status: string }[] = [];
  let slot = 0;

  const arr = [...teams];
  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < half; i++) {
      const home = arr[i], away = arr[n - 1 - i];
      if (home !== 'BYE' && away !== 'BYE') {
        // чередуем дом/гости по чётности
        const [h, a] = r % 2 === 0 ? [home, away] : [away, home];
        fixtures.push({
          season_id: seasonId, round: r + 1,
          home_club_id: h, away_club_id: a,
          scheduled_at: new Date(start + slot * intervalMinutes * 60_000).toISOString(),
          status: 'scheduled',
        });
        slot++;
      }
    }
    // вращаем (первый фиксирован)
    arr.splice(1, 0, arr.pop()!);
  }

  if (fixtures.length) await admin.from('fixtures').insert(fixtures);
  return { fixtures: fixtures.length, humanCount, bots: (clubs ?? []).filter((c) => c.is_bot).length + needBots };
}
