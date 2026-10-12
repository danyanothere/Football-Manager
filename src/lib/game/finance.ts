import 'server-only';
import type { User } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import type { TxType } from './economy';

type Admin = ReturnType<typeof createAdminClient>;

// Изменить баланс клуба и записать операцию (amount со знаком: + доход, - расход).
// Возвращает новый баланс. Запись в ledger — best-effort (если таблицы ещё нет).
// fixtureId (опц.): идемпотентность — один и тот же (type, fixture_id, club_id)
// не применяется дважды (двойные награды/зарплаты за матч невозможны).
export async function applyTransaction(
  admin: Admin, clubId: string, amount: number, type: TxType, description: string, fixtureId?: string,
): Promise<number> {
  const { data: club } = await admin.from('clubs').select('budget').eq('id', clubId).single();
  const current = Number(club?.budget ?? 0);

  if (fixtureId) {
    const { data: ex } = await admin.from('transactions')
      .select('id').eq('type', type).eq('fixture_id', fixtureId).eq('club_id', clubId).maybeSingle();
    if (ex) return current; // уже применено — не дублируем
  }

  const next = Math.max(0, current + Math.round(amount));
  await admin.from('clubs').update({ budget: next }).eq('id', clubId);
  // История (не критично, если таблицы нет). Уникальный индекс — финальная защита.
  const { error } = await admin.from('transactions')
    .insert({ club_id: clubId, type, amount: Math.round(amount), description, fixture_id: fixtureId ?? null });
  if (error && fixtureId) {
    // Конфликт уникальности = кто-то уже применил; откатываем изменение баланса.
    await admin.from('clubs').update({ budget: current }).eq('id', clubId);
    return current;
  }
  return next;
}

// Проверка прав администратора (server-side).
import { createClient } from '@/lib/supabase/server';
export async function getAdminUser(known?: User | null) {
  const supabase = await createClient();
  const user = known !== undefined ? known : (await supabase.auth.getUser()).data.user;
  if (!user) return null;
  const admins = (process.env.ADMIN_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (user.email && admins.includes(user.email.toLowerCase())) return user;
  // либо флаг в профиле
  const { data: profile } = await supabase.from('profiles').select('is_admin').eq('id', user.id).maybeSingle();
  if (profile?.is_admin) return user;
  return null;
}
