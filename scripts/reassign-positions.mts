// Пересчёт primary_position каждому игроку из его характеристик, чтобы были
// реальные LB/RB/CB/CDM/CM/CAM/LM/RM/LW/RW/ST/CF, а не только CB/CM/ST.
// Детерминированно (сторона L/R — по хешу id). Запуск:
//   node --env-file=.env.local scripts/reassign-positions.mts
import { createClient } from '@supabase/supabase-js';

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

type P = { id: string; position: string; pace: number; shooting: number; passing: number; dribbling: number; defending: number; physical: number };

const side = (id: string): 'L' | 'R' => {
  let h = 0; for (let i = 0; i < id.length; i++) h = (h + id.charCodeAt(i)) % 2;
  return h === 0 ? 'L' : 'R';
};

function detailed(p: P): string {
  if (p.position === 'GK') return 'GK';
  const s = side(p.id);
  if (p.position === 'DEF') {
    // Латерали: быстрые, не топ-обороняющиеся; крайне быстрые — латерали-вингбеки
    if (p.pace >= 78 && p.defending < 74) return s === 'L' ? 'LWB' : 'RWB';
    if (p.pace >= 73 && p.defending < 78) return s === 'L' ? 'LB' : 'RB';
    return 'CB';
  }
  if (p.position === 'MID') {
    if (p.defending >= 68 && p.defending >= p.passing - 3) return 'CDM';
    if (p.pace >= 80 && p.dribbling >= 74) return s === 'L' ? 'LM' : 'RM';
    if ((p.passing >= 74 || p.shooting >= 70) && p.dribbling >= 74 && p.defending < 60) return 'CAM';
    return 'CM';
  }
  // FWD
  if (p.pace >= 80 && p.dribbling >= 76) return s === 'L' ? 'LW' : 'RW';
  if (p.shooting >= 70) return 'ST';
  return 'CF';
}

async function main() {
  let from = 0; const all: P[] = [];
  while (true) {
    const { data } = await db.from('players').select('id, position, pace, shooting, passing, dribbling, defending, physical').range(from, from + 999);
    if (!data || !data.length) break; all.push(...(data as P[])); from += 1000; if (data.length < 1000) break;
  }
  // Группируем id по новой позиции
  const byPos: Record<string, string[]> = {};
  const dist: Record<string, number> = {};
  for (const p of all) { const pos = detailed(p); (byPos[pos] ??= []).push(p.id); dist[pos] = (dist[pos] ?? 0) + 1; }

  // Батч-апдейт: одна операция на позицию (списком id)
  for (const [pos, ids] of Object.entries(byPos)) {
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const { error } = await db.from('players').update({ primary_position: pos }).in('id', chunk);
      if (error) { console.error('update', pos, error.message); process.exit(1); }
    }
  }
  console.log('Новое распределение primary_position (' + all.length + '):');
  console.log(dist);
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
