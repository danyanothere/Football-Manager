'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { revalidatePath } from 'next/cache';
import { simulateFixture } from '@/lib/game/runMatch';
import { ensureSeason, createBotClub, generateSchedule } from '@/lib/game/league';

export async function playFriendly() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: myClub } = await supabase.from('clubs').select('id').eq('owner_id', user.id).maybeSingle();
  if (!myClub) redirect('/dashboard');

  const admin = createAdminClient();

  // Соперник: существующий бот или создаём нового
  let { data: bot } = await admin.from('clubs').select('id').eq('is_bot', true).limit(1).maybeSingle();
  if (!bot) bot = { id: await createBotClub(admin) };

  const seasonId = await ensureSeason(admin);

  const { data: fixture } = await admin.from('fixtures').insert({
    season_id: seasonId, round: 1,
    home_club_id: myClub.id, away_club_id: bot.id,
    scheduled_at: new Date().toISOString(), status: 'scheduled',
  }).select().single();

  await simulateFixture(admin, fixture!);

  redirect(`/dashboard/match/${fixture!.id}`);
}

// Запустить сезон: сгенерировать расписание (матчи запустит планировщик)
export async function startSeason() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const admin = createAdminClient();
  await generateSchedule(admin, { minBots: 4, intervalMinutes: 10 });
  revalidatePath('/dashboard/match');
}
