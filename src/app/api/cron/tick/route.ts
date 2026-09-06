// Планировщик матчей. Vercel Cron (или внешний пингер) дёргает этот
// роут по расписанию. Он находит матчи, чьё время наступило, и
// симулирует их на сервере — браузер пользователя для этого не нужен.
import { NextResponse, type NextRequest } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { simulateFixture } from '@/lib/game/runMatch';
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
  const now = new Date().toISOString();

  // Матчи, чьё время наступило и которые ещё не сыграны
  const { data: due } = await admin
    .from('fixtures')
    .select('id, season_id, home_club_id, away_club_id, seed')
    .eq('status', 'scheduled')
    .lte('scheduled_at', now)
    .order('scheduled_at', { ascending: true })
    .limit(20); // не более 20 за один тик

  const played: string[] = [];
  for (const fx of due ?? []) {
    try {
      const r = await simulateFixture(admin, fx);
      played.push(`${fx.id}: ${r.homeScore}-${r.awayScore}`);
    } catch (e) {
      console.error('sim error', fx.id, e);
    }
  }

  // Если сезон завершён — начислить призовые и закрыть его
  try { await awardSeasonIfComplete(admin); } catch (e) { console.error('season award', e); }

  return NextResponse.json({ ok: true, played: played.length, details: played });
}
