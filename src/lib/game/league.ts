// Серверный модуль лиги: сезоны, клубы-боты, генерация расписания.
import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import type { PositionType } from './types';

type Admin = ReturnType<typeof createAdminClient>;

const STARTER_SLOTS = ['GK', 'D1', 'D2', 'D3', 'D4', 'M1', 'M2', 'M3', 'M4', 'F1', 'F2'];
const SLOT_POS: Record<string, PositionType> = {
  GK: 'GK', D1: 'DEF', D2: 'DEF', D3: 'DEF', D4: 'DEF',
  M1: 'MID', M2: 'MID', M3: 'MID', M4: 'MID', F1: 'FWD', F2: 'FWD',
};

// Набрать состав клуба из НАСТОЯЩИХ свободных агентов (из датасета).
// Забирает по позициям 2 GK / 7 DEF / 7 MID / 4 FWD и строит расстановку.
export async function claimRealSquad(admin: Admin, clubId: string) {
  const plan: { pos: PositionType; count: number }[] = [
    { pos: 'GK', count: 2 }, { pos: 'DEF', count: 7 }, { pos: 'MID', count: 7 }, { pos: 'FWD', count: 4 },
  ];
  const chosen: { id: string; position: PositionType }[] = [];
  for (const line of plan) {
    // Берём случайных свободных агентов нужной позиции (разброс по рейтингу)
    const { data } = await admin
      .from('players').select('id, position')
      .is('club_id', null).eq('position', line.pos)
      .order('market_value', { ascending: false })
      .limit(120);
    const pool = (data ?? []);
    // перемешиваем и берём count
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    chosen.push(...pool.slice(0, line.count).map((p) => ({ id: p.id, position: p.position as PositionType })));
  }
  if (chosen.length) {
    await admin.from('players').update({ club_id: clubId }).in('id', chosen.map((c) => c.id));
  }

  // Расстановка: основа по слотам, остальные на скамейку
  const used = new Set<string>();
  const lineup: { club_id: string; player_id: string; slot: string | null; is_starter: boolean; order_no: number }[] = [];
  for (const slot of STARTER_SLOTS) {
    const need = SLOT_POS[slot];
    const p = chosen.find((c) => c.position === need && !used.has(c.id));
    if (p) { used.add(p.id); lineup.push({ club_id: clubId, player_id: p.id, slot, is_starter: true, order_no: 0 }); }
  }
  let bench = 0;
  for (const c of chosen) if (!used.has(c.id)) lineup.push({ club_id: clubId, player_id: c.id, slot: null, is_starter: false, order_no: bench++ });
  if (lineup.length) await admin.from('lineup_slots').insert(lineup);
}

// Гарантировать текущий сезон (создаёт лигу+сезон при отсутствии)
export async function ensureSeason(admin: Admin): Promise<string> {
  const { data: existing } = await admin.from('seasons').select('id').eq('is_current', true).maybeSingle();
  if (existing) return existing.id;
  const { data: league } = await admin.from('leagues').insert({ name: 'Лига менеджеров' }).select().single();
  const { data: season } = await admin.from('seasons').insert({ league_id: league!.id, number: 1, is_current: true }).select().single();
  return season!.id;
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
  const seasonId = await ensureSeason(admin);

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
