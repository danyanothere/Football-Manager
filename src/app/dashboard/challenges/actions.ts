'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { ensureSeason } from '@/lib/game/league';
import { ensureAutoSubmission } from '@/lib/game/submissions';
import { resolveFixture } from '@/lib/game/orchestrator';
import { notifyClubOwner } from '@/lib/game/notifications';
import { LC } from '@/lib/game/lifecycle';

async function myClub() {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('id, name').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');
  return { user, club };
}

// Отправить товарищеский вызов другому клубу-человеку.
export async function sendChallenge(formData: FormData) {
  const targetId = String(formData.get('targetClubId') ?? '');
  const { club } = await myClub();
  if (!targetId || targetId === club.id) redirect('/dashboard/clubs/' + targetId);

  const admin = createAdminClient();
  const { data: target } = await admin.from('clubs').select('id, owner_id, name').eq('id', targetId).maybeSingle();
  if (!target || !target.owner_id) redirect('/dashboard/clubs/' + targetId); // нельзя вызвать бота этим путём

  // Нет ли уже активного вызова между клубами
  const { data: exists } = await admin.from('match_challenges')
    .select('id').eq('status', 'PENDING')
    .or(`and(sender_club_id.eq.${club.id},recipient_club_id.eq.${targetId}),and(sender_club_id.eq.${targetId},recipient_club_id.eq.${club.id})`)
    .maybeSingle();
  if (exists) redirect('/dashboard/clubs/' + targetId + '?sent=1');

  await admin.from('match_challenges').insert({
    sender_club_id: club.id, recipient_club_id: targetId, status: 'PENDING',
    expires_at: new Date(Date.now() + 72 * 3600_000).toISOString(),
  });
  await notifyClubOwner(admin, targetId, 'MATCH_UPCOMING', 'Вызов на товарищеский матч',
    `${club.name} предлагает сыграть товарищеский матч.`, '/dashboard/challenges');

  revalidatePath('/dashboard/challenges');
  redirect('/dashboard/clubs/' + targetId + '?sent=1');
}

// Ответ на вызов: принять (создать матч) или отклонить.
export async function respondChallenge(formData: FormData) {
  const id = String(formData.get('id') ?? '');
  const accept = String(formData.get('accept') ?? '') === '1';
  const { club } = await myClub();
  const admin = createAdminClient();

  const { data: ch } = await admin.from('match_challenges').select('*').eq('id', id).maybeSingle();
  if (!ch || ch.recipient_club_id !== club.id || ch.status !== 'PENDING') redirect('/dashboard/challenges');

  if (!accept) {
    await admin.from('match_challenges').update({ status: 'DECLINED' }).eq('id', id);
    await notifyClubOwner(admin, ch.sender_club_id, 'MATCH_UPCOMING', 'Вызов отклонён',
      `${club.name} отклонил товарищеский вызов.`, '/dashboard/challenges');
    revalidatePath('/dashboard/challenges');
    redirect('/dashboard/challenges');
  }

  // Принят → создаём FRIENDLY матч через общий pipeline
  const seasonId = (await ensureSeason(admin)).id;
  const { data: fixture } = await admin.from('fixtures').insert({
    season_id: seasonId, round: 0, kind: 'friendly',
    home_club_id: ch.sender_club_id, away_club_id: ch.recipient_club_id,
    scheduled_at: new Date().toISOString(), status: 'scheduled', lifecycle: LC.SCHEDULED,
  }).select().single();

  await ensureAutoSubmission(admin, fixture!.id, ch.sender_club_id, false);
  await ensureAutoSubmission(admin, fixture!.id, ch.recipient_club_id, false);
  await resolveFixture(admin, fixture!.id);

  await admin.from('match_challenges').update({ status: 'ACCEPTED', fixture_id: fixture!.id }).eq('id', id);
  await notifyClubOwner(admin, ch.sender_club_id, 'MATCH_READY', 'Вызов принят — матч готов',
    `${club.name} принял вызов. Матч рассчитан — можно смотреть.`, `/dashboard/match/${fixture!.id}`);

  revalidatePath('/dashboard/challenges');
  redirect(`/dashboard/match/${fixture!.id}`);
}
