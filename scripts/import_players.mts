/**
 * Импорт НАСТОЯЩИХ игроков из CSV (например, датасет FIFA/FC с Kaggle:
 * "players_22.csv" от sofifa) в таблицу players как свободных агентов.
 *
 * Запуск:
 *   npx tsx scripts/import_players.mts <путь-к-csv> [лимит]
 * Пример:
 *   npx tsx scripts/import_players.mts players_22.csv 500
 *
 * Ожидаемые колонки (гибко — что найдётся, то и берём):
 *   short_name / long_name, player_positions, overall, age, value_eur,
 *   pace, shooting, passing, dribbling, defending, physic
 * Для вратарей pace/shooting и т.п. могут быть пустыми — подставим из overall.
 */
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { playerPrice } from '../src/lib/game/economy';

const [, , csvPath, limitArg, offsetArg] = process.argv;
if (!csvPath) { console.error('Укажи путь к CSV: npx tsx scripts/import_players.mts <файл.csv> [лимит] [смещение]'); process.exit(1); }
const limit = limitArg ? Number(limitArg) : 500;
const offset = offsetArg ? Number(offsetArg) : 0; // сколько верхних строк пропустить (уже залитых)

// env из .env.local
const env = Object.fromEntries(
  readFileSync('.env.local', 'utf8').split('\n').filter((l) => l.includes('='))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
);
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

// Простой CSV-парсер с поддержкой кавычек
function parseCSV(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQ = false;
      else field += c;
    } else {
      if (c === '"') inQ = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else if (c === '\r') { /* skip */ }
      else field += c;
    }
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  const header = rows.shift()!.map((h) => h.trim());
  return rows.filter((r) => r.length > 1).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
}

function clamp(n: number, lo = 1, hi = 99) { return Math.max(lo, Math.min(hi, Math.round(n))); }
function num(v: string, def = 50) { const n = Number(v); return Number.isFinite(n) && v !== '' ? n : def; }

function mapPosition(raw: string): 'GK' | 'DEF' | 'MID' | 'FWD' {
  const first = (raw || '').split(',')[0].trim().toUpperCase();
  if (first === 'GK') return 'GK';
  if (['CB', 'LB', 'RB', 'LWB', 'RWB', 'RCB', 'LCB'].includes(first)) return 'DEF';
  if (['CDM', 'CM', 'CAM', 'LM', 'RM', 'RCM', 'LCM'].includes(first)) return 'MID';
  return 'FWD';
}

const text = readFileSync(csvPath, 'utf8');
const rows = parseCSV(text).slice(offset, offset + limit);
console.log(`Прочитано строк: ${rows.length} (пропущено сверху: ${offset})`);

const players = rows.map((r) => {
  const name = (r.short_name || r.long_name || 'Unknown Player').trim();
  const parts = name.split(' ');
  const position = mapPosition(r.player_positions);
  const ovr = num(r.overall, 60);
  const isGK = position === 'GK';
  return {
    club_id: null,
    first_name: parts.length > 1 ? parts[0] : name,
    last_name: parts.length > 1 ? parts.slice(1).join(' ') : '',
    age: clamp(num(r.age, 24), 15, 45),
    position,
    preferred_slot: isGK ? 'GK' : position === 'DEF' ? 'CB' : position === 'MID' ? 'CM' : 'ST',
    pace: clamp(num(r.pace, ovr)),
    shooting: clamp(num(r.shooting, isGK ? 20 : ovr)),
    passing: clamp(num(r.passing, ovr)),
    dribbling: clamp(num(r.dribbling, ovr)),
    defending: clamp(num(r.defending, isGK ? 25 : ovr)),
    physical: clamp(num(r.physic || r.physical, ovr)),
    goalkeeping: clamp(isGK ? ovr : 10),
    market_value: playerPrice(ovr, clamp(num(r.age, 24), 15, 45)),
  };
});

// Вставляем пачками по 500
let inserted = 0;
for (let i = 0; i < players.length; i += 500) {
  const batch = players.slice(i, i + 500);
  const { error } = await admin.from('players').insert(batch);
  if (error) { console.error('Ошибка вставки:', error.message); break; }
  inserted += batch.length;
  console.log(`Вставлено ${inserted}/${players.length}`);
}
console.log(`Готово! Импортировано игроков: ${inserted}. Они появятся на трансферном рынке.`);
