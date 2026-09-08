/**
 * ПОЛНЫЙ СБРОС ЛИГИ + импорт всех игроков из CSV с детальными позициями.
 * Стирает: игроков, историю матчей/симуляций/событий, submissions, view-states,
 * challenges, notifications, transactions, season_clubs, sub_rules, lineup_slots,
 * player_stats, fixtures, seasons, клубы-боты.
 * Сохраняет: аккаунты и клубы людей (owner_id != null) — имя/цвета/владелец.
 * Заново: бюджет 5M каждому, сбалансированный состав по детальным позициям,
 * свежие боты, тактика 4-4-2.
 *
 * Запуск: node --env-file=.env.local scripts/reset-league.mts
 */
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { playerPrice, STARTING_BUDGET, STARTER_QUALITY_RANGE, STARTER_FILLER_RANGE } from '../src/lib/game/economy.ts';

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const CSV = 'FC26_20250921.csv';

// ---- позиции ----
const DETAILED = ['GK', 'LB', 'CB', 'RB', 'LWB', 'RWB', 'CDM', 'CM', 'CAM', 'LM', 'RM', 'LW', 'RW', 'CF', 'ST'];
type Broad = 'GK' | 'DEF' | 'MID' | 'FWD';
function normDetailed(tok: string): string | null {
  const t = tok.trim().toUpperCase();
  if (DETAILED.includes(t)) return t;
  const map: Record<string, string> = { LCB: 'CB', RCB: 'CB', LCM: 'CM', RCM: 'CM', LST: 'ST', RST: 'ST', LWM: 'LM', RWM: 'RM', LF: 'CF', RF: 'CF' };
  return map[t] ?? null;
}
function broadOf(det: string): Broad {
  if (det === 'GK') return 'GK';
  if (['LB', 'CB', 'RB', 'LWB', 'RWB'].includes(det)) return 'DEF';
  if (['CDM', 'CM', 'CAM', 'LM', 'RM'].includes(det)) return 'MID';
  return 'FWD';
}

// ---- CSV ----
function parseCSV(text: string): Record<string, string>[] {
  const rows: string[][] = []; let row: string[] = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) { const c = text[i];
    if (inQ) { if (c === '"' && text[i + 1] === '"') { field += '"'; i++; } else if (c === '"') inQ = false; else field += c; }
    else { if (c === '"') inQ = true; else if (c === ',') { row.push(field); field = ''; } else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; } else if (c === '\r') {} else field += c; }
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  const header = rows.shift()!.map((h) => h.trim());
  return rows.filter((r) => r.length > 1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}
const clamp = (n: number, lo = 1, hi = 99) => Math.max(lo, Math.min(hi, Math.round(n)));
const num = (v: string, def = 50) => { const n = Number(v); return Number.isFinite(n) && v !== '' ? n : def; };
const shuffle = <T,>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

async function delAll(table: string) {
  const { error } = await db.from(table).delete().not('id', 'is', null);
  if (error && !/does not exist/.test(error.message)) console.log('  ! delete', table, error.message);
  else console.log('  🧹', table);
}

// ---- составы ----
const STARTER_SLOTS = ['GK', 'RB', 'RCB', 'LCB', 'LB', 'RM', 'RCM', 'LCM', 'LM', 'RST', 'LST'];
const SLOT_GROUP: Record<string, Broad> = { GK: 'GK', RB: 'DEF', RCB: 'DEF', LCB: 'DEF', LB: 'DEF', RM: 'MID', RCM: 'MID', LCM: 'MID', LM: 'MID', RST: 'FWD', LST: 'FWD' };
const PLAN: [string, number][] = [['GK', 2], ['CB', 3], ['LB', 1], ['RB', 1], ['CDM', 1], ['CM', 3], ['CAM', 1], ['LW', 1], ['RW', 1], ['ST', 2], ['CF', 1]];
const used = new Set<string>();

async function pick(pos: string, n: number, chosen: { id: string; position: Broad }[]) {
  if (n <= 0) return;
  const q = await db.from('players').select('id, position, primary_position')
    .is('club_id', null).eq('primary_position', pos)
    .gte('market_value', STARTER_FILLER_RANGE[0]).lte('market_value', STARTER_QUALITY_RANGE[1])
    .order('market_value', { ascending: false }).limit(120);
  let pool = (q.data ?? []).filter((p) => !used.has(p.id));
  if (pool.length < n) {
    const g = broadOf(pos);
    const q2 = await db.from('players').select('id, position, primary_position')
      .is('club_id', null).eq('position', g)
      .gte('market_value', STARTER_FILLER_RANGE[0]).lte('market_value', STARTER_QUALITY_RANGE[1])
      .order('market_value', { ascending: false }).limit(200);
    pool = [...pool, ...(q2.data ?? []).filter((p) => !used.has(p.id) && !pool.some((x) => x.id === p.id))];
  }
  shuffle(pool);
  for (const p of pool.slice(0, n)) { used.add(p.id); chosen.push({ id: p.id, position: p.position as Broad }); }
}

async function claimSquad(clubId: string) {
  const chosen: { id: string; position: Broad }[] = [];
  for (const [pos, n] of PLAN) await pick(pos, n, chosen);
  // добор до 20
  if (chosen.length < 20) {
    const q = await db.from('players').select('id, position')
      .is('club_id', null).gte('market_value', STARTER_FILLER_RANGE[0]).lte('market_value', STARTER_QUALITY_RANGE[1])
      .order('market_value', { ascending: false }).limit(300);
    for (const p of shuffle((q.data ?? []).filter((x) => !used.has(x.id)))) { if (chosen.length >= 20) break; used.add(p.id); chosen.push({ id: p.id, position: p.position as Broad }); }
  }
  if (!chosen.length) return;
  await db.from('players').update({ club_id: clubId }).in('id', chosen.map((c) => c.id));

  const usedL = new Set<string>();
  const lineup: { club_id: string; player_id: string; slot: string | null; is_starter: boolean; order_no: number }[] = [];
  for (const slot of STARTER_SLOTS) {
    const need = SLOT_GROUP[slot];
    const p = chosen.find((c) => c.position === need && !usedL.has(c.id)) ?? chosen.find((c) => !usedL.has(c.id));
    if (p) { usedL.add(p.id); lineup.push({ club_id: clubId, player_id: p.id, slot, is_starter: true, order_no: 0 }); }
  }
  let b = 0; for (const c of chosen) if (!usedL.has(c.id)) lineup.push({ club_id: clubId, player_id: c.id, slot: null, is_starter: false, order_no: b++ });
  if (lineup.length) await db.from('lineup_slots').insert(lineup);
}

async function main() {
  console.log('\n== 1. Чистка ==');
  for (const t of ['match_events', 'fixture_submissions', 'fixture_simulations', 'match_view_states', 'match_challenges', 'notifications', 'player_stats', 'sub_rules', 'lineup_slots', 'transactions', 'season_clubs', 'fixtures']) await delAll(t);
  // seasons: удаляем все
  await db.from('seasons').delete().not('id', 'is', null); console.log('  🧹 seasons');
  // все игроки
  await db.from('players').delete().not('id', 'is', null); console.log('  🧹 players');
  // боты (клубы без владельца) + их тактика
  const { data: bots } = await db.from('clubs').select('id').is('owner_id', null);
  for (const b of bots ?? []) { await db.from('tactics').delete().eq('club_id', b.id); }
  await db.from('clubs').delete().is('owner_id', null); console.log(`  🧹 боты: ${(bots ?? []).length}`);

  console.log('\n== 2. Импорт игроков из CSV ==');
  const rows = parseCSV(readFileSync(CSV, 'utf8'));
  const players = rows.map((r) => {
    const name = (r.short_name || r.long_name || 'Unknown').trim();
    const parts = name.split(' ');
    const posTokens = (r.player_positions || '').split(',').map((s) => normDetailed(s)).filter(Boolean) as string[];
    const primary = posTokens[0] ?? 'CM';
    const secondary = [...new Set(posTokens.slice(1))].filter((p) => p !== primary);
    const broad = broadOf(primary);
    const isGK = broad === 'GK';
    const ovr = num(r.overall, 60);
    const age = clamp(num(r.age, 24), 15, 45);
    return {
      club_id: null,
      first_name: parts.length > 1 ? parts[0] : name,
      last_name: parts.length > 1 ? parts.slice(1).join(' ') : '',
      age, position: broad, primary_position: primary, secondary_positions: secondary,
      preferred_slot: primary, // валидный enum (детальная позиция)
      pace: clamp(num(r.pace, ovr)), shooting: clamp(num(r.shooting, isGK ? 20 : ovr)),
      passing: clamp(num(r.passing, ovr)), dribbling: clamp(num(r.dribbling, ovr)),
      defending: clamp(num(r.defending, isGK ? 25 : ovr)), physical: clamp(num(r.physic || r.physical, ovr)),
      goalkeeping: clamp(isGK ? ovr : 12),
      market_value: playerPrice(ovr, age),
    };
  });
  let ins = 0;
  for (let i = 0; i < players.length; i += 500) {
    const { error } = await db.from('players').insert(players.slice(i, i + 500));
    if (error) { console.error('  ! insert', error.message); break; }
    ins += Math.min(500, players.length - i);
  }
  console.log(`  ✅ импортировано игроков: ${ins}`);

  console.log('\n== 3. Составы клубов-людей ==');
  const { data: humans } = await db.from('clubs').select('id, name').not('owner_id', 'is', null);
  for (const c of humans ?? []) {
    await db.from('clubs').update({ budget: STARTING_BUDGET }).eq('id', c.id);
    await db.from('tactics').upsert({ club_id: c.id, formation_id: '4-4-2', style: 'possession', defensive_line: 50, tempo: 50, aggression: 50 }, { onConflict: 'club_id' });
    await claimSquad(c.id);
    console.log(`  ✅ ${c.name}`);
  }

  console.log('\n== 4. Боты ==');
  const BOT = [['ФК Волки', 'ВОЛ', '#f59e0b', '#111827'], ['Атлетико Сити', 'АТЛ', '#45a3ff', '#0b1220'], ['Динамо Порт', 'ДИН', '#ff6374', '#160a0d'], ['Реал Гавань', 'РГ', '#a78bfa', '#160f24'], ['Спартак Юг', 'СЮ', '#22d3ee', '#07171a']];
  for (const [name, short, primary, secondary] of BOT) {
    const { data: club } = await db.from('clubs').insert({ owner_id: null, is_bot: true, name, short_name: short, primary_color: primary, secondary_color: secondary, budget: STARTING_BUDGET }).select().single();
    await db.from('tactics').insert({ club_id: club!.id, formation_id: '4-4-2', style: 'quick_attack', defensive_line: 55, tempo: 60, aggression: 55 });
    await claimSquad(club!.id);
    console.log(`  ✅ ${name}`);
  }

  console.log('\n== ГОТОВО ==\n');
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
