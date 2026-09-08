// Нормализация слот-кодов схем к валидному enum slot_code.
// Импортированные FC26-схемы используют D1/M1/F1… — их нет в enum, из-за чего
// сохранение состава падает. Переназначаем валидные УНИКАЛЬНЫЕ коды по pos + y.
// Запуск: node --env-file=.env.local scripts/fix-formations.mts
import { createClient } from '@supabase/supabase-js';

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

const VALID = new Set(['GK','LB','LCB','CB','RCB','RB','LWB','RWB','CDM','LCM','CM','RCM','CAM','LM','RM','LW','RW','LST','ST','RST','CF']);

// Шаблоны кодов по группе и количеству (слева-направо по оси y)
const DEF: Record<number, string[]> = {
  1: ['CB'], 2: ['LCB', 'RCB'], 3: ['LCB', 'CB', 'RCB'],
  4: ['LB', 'LCB', 'RCB', 'RB'], 5: ['LWB', 'LCB', 'CB', 'RCB', 'RWB'],
};
const MID: Record<number, string[]> = {
  1: ['CM'], 2: ['LCM', 'RCM'], 3: ['LCM', 'CM', 'RCM'],
  4: ['LM', 'LCM', 'RCM', 'RM'], 5: ['LM', 'LCM', 'CM', 'RCM', 'RM'],
  6: ['LM', 'LCM', 'CDM', 'CAM', 'RCM', 'RM'],
};
const FWD: Record<number, string[]> = {
  1: ['ST'], 2: ['LST', 'RST'], 3: ['LW', 'ST', 'RW'], 4: ['LW', 'LST', 'RST', 'RW'],
};
const POOL: Record<string, string[]> = {
  DEF: ['LB', 'LWB', 'LCB', 'CB', 'RCB', 'RWB', 'RB'],
  MID: ['LM', 'LCM', 'CDM', 'CM', 'CAM', 'RCM', 'RM'],
  FWD: ['LW', 'LST', 'CF', 'ST', 'RST', 'RW'],
};

type Slot = { slot: string; x: number; y: number; pos?: string };

function codesFor(group: 'DEF' | 'MID' | 'FWD', n: number): string[] {
  const tpl = (group === 'DEF' ? DEF : group === 'MID' ? MID : FWD)[n];
  if (tpl) return tpl;
  return POOL[group].slice(0, n); // фолбэк для нетипичных количеств
}

async function main() {
  const { data: formations } = await db.from('formations').select('id, slots');
  let fixed = 0;
  for (const f of formations ?? []) {
    const slots = f.slots as Slot[];
    if (slots.every((s) => VALID.has(s.slot))) continue; // уже валидна

    // группируем по pos (или по коду-префиксу, если pos нет)
    const groupOf = (s: Slot): 'GK' | 'DEF' | 'MID' | 'FWD' => {
      if (s.pos === 'GK' || s.slot === 'GK') return 'GK';
      if (s.pos === 'DEF' || s.slot[0] === 'D') return 'DEF';
      if (s.pos === 'FWD' || s.slot[0] === 'F') return 'FWD';
      return 'MID';
    };
    const groups: Record<string, Slot[]> = { GK: [], DEF: [], MID: [], FWD: [] };
    for (const s of slots) groups[groupOf(s)].push(s);

    const out: Slot[] = [];
    for (const s of groups.GK) out.push({ ...s, slot: 'GK', pos: 'GK' });
    for (const g of ['DEF', 'MID', 'FWD'] as const) {
      const arr = groups[g].slice().sort((a, b) => a.y - b.y); // слева-направо
      const codes = codesFor(g, arr.length);
      arr.forEach((s, i) => out.push({ ...s, slot: codes[i] ?? `${g}${i}`, pos: g }));
    }
    // сохраняем в исходном порядke слотов не важно; проверим уникальность
    const uniq = new Set(out.map((s) => s.slot));
    if (uniq.size !== out.length) { console.log('⚠ dup codes in', f.id, out.map((s) => s.slot).join(',')); continue; }

    const { error } = await db.from('formations').update({ slots: out }).eq('id', f.id);
    if (error) console.log('❌', f.id, error.message);
    else { fixed++; }
  }
  console.log(`\nНормализовано схем: ${fixed} из ${(formations ?? []).length}`);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
