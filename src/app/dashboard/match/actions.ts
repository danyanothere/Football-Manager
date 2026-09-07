'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { revalidatePath } from 'next/cache';
import { simulateFixture, playRound } from '@/lib/game/runMatch';
import { ensureSeason, createBotClub, generateSchedule } from '@/lib/game/league';
import { applyTransaction } from '@/lib/game/finance';
import { SEASON_SPONSOR_REWARD } from '@/lib/game/economy';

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

  const seasonId = (await ensureSeason(admin)).id;

  const { data: fixture } = await admin.from('fixtures').insert({
    season_id: seasonId, round: 1,
    home_club_id: myClub.id, away_club_id: bot.id,
    scheduled_at: new Date().toISOString(), status: 'scheduled',
  }).select().single();

  await simulateFixture(admin, fixture!, true); // товарищеский — без денежной награды

  redirect(`/dashboard/match/${fixture!.id}`);
}

// Сыграть матч тура: матч пользователя + AI-матчи этого тура; затем — результаты тура
export async function playNextLeagueMatch() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: myClub } = await supabase.from('clubs').select('id').eq('owner_id', user.id).maybeSingle();
  if (!myClub) redirect('/dashboard');

  const admin = createAdminClient();
  let res = await playRound(admin, myClub.id);
  if (!res) {
    // Нет запланированных туров — создаём сезон (со спонсором) и расписание
    const season = await ensureSeason(admin);
    if (season.created) await applyTransaction(admin, myClub.id, SEASON_SPONSOR_REWARD, 'SPONSOR', `Спонсор (сезон ${season.number})`);
    await generateSchedule(admin, { minBots: 5, intervalMinutes: 10 });
    res = await playRound(admin, myClub.id);
  }
  if (!res) redirect('/dashboard/match');

  revalidatePath('/dashboard');
  redirect(`/dashboard/match/${res.userFixtureId}?round=1`);
}

// Запустить сезон: сгенерировать расписание (матчи запустит планировщик)
export async function startSeason() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: myClub } = await supabase.from('clubs').select('id').eq('owner_id', user.id).maybeSingle();
  if (!myClub) redirect('/dashboard');

  const admin = createAdminClient();
  // Спонсор выплачивается только при создании НОВОГО сезона (нельзя фармить)
  const season = await ensureSeason(admin);
  if (season.created) {
    await applyTransaction(admin, myClub.id, SEASON_SPONSOR_REWARD, 'SPONSOR', `Спонсор (сезон ${season.number})`);
  }
  await generateSchedule(admin, { minBots: 4, intervalMinutes: 10 });
  revalidatePath('/dashboard/match');
  revalidatePath('/dashboard');
}
