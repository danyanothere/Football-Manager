// Отдаёт события матча ТОЛЬКО до текущей игровой минуты (upTo).
// Прямое чтение match_events закрыто RLS для незавершённых матчей — таймлайн
// идущего матча доступен лишь здесь, и лишь участнику (или всем, если опубликован).
import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const admin = createAdminClient();
  const { data: fx } = await admin.from('fixtures')
    .select('id, home_club_id, away_club_id, lifecycle').eq('id', id).maybeSingle();
  if (!fx) return NextResponse.json({ error: 'not found' }, { status: 404 });

  // Доступ: опубликованный матч смотрят все; идущий — только участник.
  const published = fx.lifecycle === 'published';
  if (!published) {
    const { data: myClubs } = await admin.from('clubs').select('id').eq('owner_id', user.id);
    const mine = new Set((myClubs ?? []).map((c) => c.id));
    if (!mine.has(fx.home_club_id) && !mine.has(fx.away_club_id)) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    }
  }

  const upTo = Math.max(0, Math.min(90, Number(req.nextUrl.searchParams.get('upTo') ?? 0)));
  const { data: events } = await admin.from('match_events')
    .select('id, minute, type, club_id, player_id, detail')
    .eq('fixture_id', id).lte('minute', upTo)
    .order('minute', { ascending: true }).order('created_at', { ascending: true });

  const revealed = (events ?? []).map((e) => ({
    id: e.id, minute: e.minute, type: e.type, clubId: e.club_id as string | null,
    playerId: e.player_id as string | null,
    text: (e.detail as { text?: string } | null)?.text ?? `${e.minute}' ${e.type}`,
  }));
  return NextResponse.json({ events: revealed });
}
