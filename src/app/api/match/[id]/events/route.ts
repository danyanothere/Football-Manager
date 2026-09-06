// Отдаёт события матча ТОЛЬКО до текущей игровой минуты (upTo).
// Будущие события (голы/карточки/травмы) клиенту не передаются — нет утечки результата.
import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const upTo = Math.max(0, Math.min(90, Number(req.nextUrl.searchParams.get('upTo') ?? 0)));

  const { data: events } = await supabase
    .from('match_events')
    .select('id, minute, type, club_id, detail')
    .eq('fixture_id', id)
    .lte('minute', upTo)
    .order('minute', { ascending: true })
    .order('created_at', { ascending: true });

  const revealed = (events ?? []).map((e) => ({
    id: e.id, minute: e.minute, type: e.type, clubId: e.club_id as string | null,
    text: (e.detail as { text?: string } | null)?.text ?? `${e.minute}' ${e.type}`,
  }));

  return NextResponse.json({ events: revealed });
}
