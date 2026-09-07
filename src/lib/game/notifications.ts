// Серверный помощник для inbox-уведомлений.
import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';

type Admin = ReturnType<typeof createAdminClient>;

export type NotificationType =
  | 'MATCH_UPCOMING' | 'OPPONENT_READY' | 'MATCH_READY' | 'MATCH_RESULT'
  | 'PLAYER_INJURED' | 'PLAYER_RECOVERED' | 'TRAINING_COMPLETE'
  | 'FINANCE' | 'SEASON_REWARD';

export async function notify(
  admin: Admin, userId: string, type: NotificationType,
  title: string, body?: string, href?: string,
) {
  await admin.from('notifications').insert({ user_id: userId, type, title, body: body ?? null, href: href ?? null });
}

// Уведомить владельца клуба (если это человек). Возвращает user_id или null.
export async function notifyClubOwner(
  admin: Admin, clubId: string, type: NotificationType,
  title: string, body?: string, href?: string,
): Promise<string | null> {
  const { data: club } = await admin.from('clubs').select('owner_id').eq('id', clubId).maybeSingle();
  if (!club?.owner_id) return null;
  await notify(admin, club.owner_id, type, title, body, href);
  return club.owner_id;
}
