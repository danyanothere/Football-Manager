// Планировщик матчей. Vercel Cron (или внешний пингер) дёргает этот
// роут по расписанию. Он находит матчи, чьё время наступило, и
// симулирует их на сервере — браузер пользователя для этого не нужен.
import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveEligibleFixtures } from '@/lib/game/orchestrator';
import { sweepLiveSessions } from '@/lib/game/matchSession';
import { awardSeasonIfComplete } from '@/lib/game/league';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  // Защита: секрет в заголовке или в ?key=. Vercel Cron шлёт Bearer.
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.get('authorization');
    const key = req.nextUrl.searchParams.get('key');
    if (auth !== `Bearer ${secret}` && key !== secret) {
      return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    }
  }

  const admin = createAdminClient();

  // Оркестратор: bot-submissions, дедлайн-фолбэк, симуляция готовых, публикация.
  // Идемпотентно — повторный вызов не создаёт дублей симуляций/наград.
  let resolved = 0;
  try { const r = await resolveEligibleFixtures(admin); resolved = r.resolved; }
  catch (e) { console.error('orchestrator error', e); }

  // Авто-финализация live-сессий, достигших FULL_TIME или брошенных
  try { await sweepLiveSessions(admin); } catch (e) { console.error('sweep sessions', e); }

  // Если сезон завершён — начислить призовые и закрыть его
  try { await awardSeasonIfComplete(admin); } catch (e) { console.error('season award', e); }

  return NextResponse.json({ ok: true, resolved });
}
