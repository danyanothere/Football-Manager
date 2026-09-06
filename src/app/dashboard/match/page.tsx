import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { playFriendly } from './actions';

export default async function MatchLobby() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  // Последние матчи
  const { data: recent } = await supabase
    .from('fixtures')
    .select('id, home_score, away_score, home:home_club_id(name), away:away_club_id(name), created_at')
    .or(`home_club_id.eq.${club.id},away_club_id.eq.${club.id}`)
    .order('created_at', { ascending: false })
    .limit(5);

  return (
    <main className="min-h-screen bg-[#0a110c] text-[#e7f0ea]">
      <header className="border-b border-white/10 bg-[#0d160f]">
        <div className="max-w-2xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg grid place-items-center font-bold" style={{ background: club.primary_color, color: club.secondary_color }}>{club.short_name}</div>
            <h1 className="text-lg font-bold">{club.name}</h1>
          </div>
          <nav className="flex gap-1 text-sm">
            <Link href="/dashboard" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Состав</Link>
            <Link href="/dashboard/tactics" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Тактика</Link>
            <Link href="/dashboard/match" className="px-3 py-1.5 rounded-lg bg-white/10 text-white">Матч</Link>
          </nav>
        </div>
      </header>

      <div className="max-w-2xl mx-auto px-4 py-8">
        <div className="text-center bg-gradient-to-b from-[#12211a] to-[#0d160f] border border-white/10 rounded-2xl p-8 mb-6">
          <div className="text-4xl mb-3">⚽</div>
          <h2 className="text-xl font-bold mb-1">Товарищеский матч</h2>
          <p className="text-sm text-[#8fb59d] mb-6">Твоя тактика и состав против клуба-соперника. Матч симулируется на сервере.</p>
          <form action={playFriendly}>
            <button className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#07120b] font-semibold px-6 py-3 text-sm transition">
              Сыграть матч →
            </button>
          </form>
        </div>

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
    </main>
  );
}
