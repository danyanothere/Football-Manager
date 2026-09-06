'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createAdminClient } from '@/lib/supabase/admin';
import { applyTransaction, getAdminUser } from '@/lib/game/finance';

export async function adjustFunds(formData: FormData) {
  const admin = await getAdminUser();
  if (!admin) redirect('/dashboard'); // server-side защита

  const clubId = String(formData.get('club_id'));
  const mode = String(formData.get('mode')); // add | remove | set
  const amount = Math.max(0, Math.round(Number(formData.get('amount') || 0)));
  const reason = String(formData.get('reason') || 'Корректировка администратора');
  if (!clubId || !amount) redirect('/dashboard/admin?error=' + encodeURIComponent('Укажи клуб и сумму'));

  const db = createAdminClient();
  let delta = 0;
  if (mode === 'add') delta = amount;
  else if (mode === 'remove') delta = -amount;
  else if (mode === 'set') {
    const { data: club } = await db.from('clubs').select('budget').eq('id', clubId).single();
    delta = amount - Number(club?.budget ?? 0);
  }
  await applyTransaction(db, clubId, delta, 'ADMIN_ADJUSTMENT', reason);

  revalidatePath('/dashboard/admin');
  redirect('/dashboard/admin?ok=1');
}
