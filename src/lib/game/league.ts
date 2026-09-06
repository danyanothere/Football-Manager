// Серверный модуль лиги: сезоны, клубы-боты, генерация расписания.
import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { generateSquad } from './generate';
import type { PositionType } from './types';

type Admin = ReturnType<typeof createAdminClient>;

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

  const { data: club } = await admin.from('clubs')
    .insert({ owner_id: null, is_bot: true, name, short_name: short, primary_color: '#f59e0b', secondary_color: '#111827' })
    .select().single();

  const squad = generateSquad().map((p) => ({ ...p, club_id: club!.id }));
  const { data: players } = await admin.from('players').insert(squad).select();
  await admin.from('tactics').insert({ club_id: club!.id, formation_id: '4-4-2', style: 'quick_attack' });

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
