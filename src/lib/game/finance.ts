import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import type { TxType } from './economy';

type Admin = ReturnType<typeof createAdminClient>;

// Изменить баланс клуба и записать операцию (amount со знаком: + доход, - расход).
// Возвращает новый баланс. Запись в ledger — best-effort (если таблицы ещё нет).
export async function applyTransaction(
  admin: Admin, clubId: string, amount: number, type: TxType, description: string
): Promise<number> {
  const { data: club } = await admin.from('clubs').select('budget').eq('id', clubId).single();
  const current = Number(club?.budget ?? 0);
  const next = Math.max(0, current + Math.round(amount));
  await admin.from('clubs').update({ budget: next }).eq('id', clubId);
  // История (не критично, если таблицы нет)
  await admin.from('transactions').insert({ club_id: clubId, type, amount: Math.round(amount), description });
  return next;
}

// Проверка прав администратора (server-side).
import { createClient } from '@/lib/supabase/server';
export async function getAdminUser() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const admins = (process.env.ADMIN_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (user.email && admins.includes(user.email.toLowerCase())) return user;
  // либо флаг в профиле
  const { data: profile } = await supabase.from('profiles').select('is_admin').eq('id', user.id).maybeSingle();
  if (profile?.is_admin) return user;
  return null;
}
