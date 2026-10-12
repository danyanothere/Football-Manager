// Продвижение LIVE-матча (опрос клиента раз в 800 мс).
// Это Route Handler, а не Server Action: Server Actions Next.js выполняются
// строго по очереди, и опрос блокировал бы замены/паузу пользователя.
import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { advanceSession } from '@/lib/game/matchSession';

export const dynamic = 'force-dynamic';

// Участники матча не меняются — кэшируем проверку на время жизни инстанса,
// чтобы не ходить в БД на каждом тике.
const participants = new Map<string, boolean>();

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const admin = createAdminClient();
  const key = `${id}:${user.id}`;
  let ok = participants.get(key);
  if (ok === undefined) {
    // Один запрос вместо двух: владельцы обоих клубов матча.
    const { data: fx } = await admin.from('fixtures')
      .select('home:home_club_id(owner_id), away:away_club_id(owner_id)').eq('id', id).maybeSingle();
    const owner = (c: unknown) => (c as { owner_id: string | null } | null)?.owner_id;
    ok = !!fx && (owner(fx.home) === user.id || owner(fx.away) === user.id);
    if (fx) participants.set(key, ok);
  }
  if (!ok) return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const snap = await advanceSession(admin, id);
  return NextResponse.json(snap, { headers: { 'Cache-Control': 'no-store' } });
}
