// Фоновое доигрывание брошенных LIVE-матчей без ожидания суточного cron.
// Вызывается через after() — уже ПОСЛЕ отправки страницы, ответ не задерживает.
// Не чаще раза в минуту на инстанс; sweepLiveSessions идемпотентна (CAS-локи),
// поэтому параллельный запуск на разных инстансах безопасен.
import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { sweepLiveSessions } from './matchSession';

const INTERVAL_MS = 60_000;
let lastRun = 0;
let running = false;

export async function sweepAbandonedMatches() {
  const now = Date.now();
  if (running || now - lastRun < INTERVAL_MS) return;
  running = true; lastRun = now;
  try { await sweepLiveSessions(createAdminClient()); }
  catch (e) { console.error('background sweep', e); }
  finally { running = false; }
}
