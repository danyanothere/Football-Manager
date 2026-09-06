import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { playFriendly, startSeason } from './actions';

export default async function MatchLobby() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  // Последние сыгранные матчи
  const { data: recent } = await supabase
    .from('fixtures')
    .select('id, home_score, away_score, home:home_club_id(name), away:away_club_id(name), created_at')
    .or(`home_club_id.eq.${club.id},away_club_id.eq.${club.id}`)
    .eq('status', 'finished')
    .order('created_at', { ascending: false })
    .limit(5);

  // Ближайшие запланированные матчи (запустит планировщик)
  const { data: upcoming } = await supabase
    .from('fixtures')
    .select('id, scheduled_at, round, home:home_club_id(name, short_name), away:away_club_id(name, short_name)')
    .or(`home_club_id.eq.${club.id},away_club_id.eq.${club.id}`)
    .eq('status', 'scheduled')
    .order('scheduled_at', { ascending: true })
    .limit(6);

  return (
    <div className="max-w-2xl mx-auto px-4 md:px-8 py-6 md:py-8">
      <h1 className="font-display text-3xl font-semibold mb-5">Матч</h1>
      <div>
        <div className="text-center bg-gradient-to-b from-[var(--bg-card)] to-[var(--bg-elev)] border border-[var(--line)] rounded-2xl p-8 mb-6">
          <div className="text-4xl mb-3">⚽</div>
          <h2 className="text-xl font-bold mb-1">Товарищеский матч</h2>
          <p className="text-sm text-[#8fb59d] mb-6">Твоя тактика и состав против клуба-соперника. Матч симулируется на сервере.</p>
          <div className="flex flex-wrap gap-3 justify-center">
            <form action={playFriendly}>
              <button className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#07120b] font-semibold px-6 py-3 text-sm transition">
                Быстрый матч →
              </button>
            </form>
            <form action={startSeason}>
              <button className="rounded-lg bg-[#0d160f] border border-emerald-500/40 hover:border-emerald-400 text-emerald-300 font-semibold px-6 py-3 text-sm transition">
                Запустить сезон 🗓️
              </button>
            </form>
          </div>
          <p className="text-[11px] text-[#8fb59d] mt-3">«Запустить сезон» создаёт расписание — матчи сыграются <b>сами</b> по времени, даже если закрыть браузер.</p>
        </div>

        {upcoming && upcoming.length > 0 && (
          <div className="mb-6">
            <h3 className="text-xs uppercase tracking-wider text-[#8fb59d] mb-2">Ближайшие матчи</h3>
            <ul className="space-y-1.5">
              {upcoming.map((f) => {
                const h = f.home as unknown as { name: string; short_name: string };
                const a = f.away as unknown as { name: string; short_name: string };
                const when = new Date(f.scheduled_at).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
                return (
                  <li key={f.id} className="flex items-center justify-between rounded-lg bg-[#12211a] border border-white/5 px-4 py-2.5 text-sm">
                    <span className="truncate flex-1">{h.name}</span>
                    <span className="text-[#8fb59d] text-xs px-3">{when}</span>
                    <span className="truncate flex-1 text-right">{a.name}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {recent && recent.length > 0 && (
          <>
            <h3 className="text-xs uppercase tracking-wider text-[#8fb59d] mb-2">Последние матчи</h3>
            <ul className="space-y-1.5">
              {recent.map((f) => {
                const h = f.home as unknown as { name: string };
                const a = f.away as unknown as { name: string };
                return (
                  <li key={f.id}>
                    <Link href={`/dashboard/match/${f.id}`}
                      className="flex items-center justify-between rounded-lg bg-[#12211a] border border-white/5 px-4 py-2.5 text-sm hover:border-emerald-500/40">
                      <span className="truncate">{h.name}</span>
                      <span className="font-bold tabular-nums px-3">{f.home_score} : {f.away_score}</span>
                      <span className="truncate text-right">{a.name}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
