import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';

export default async function TablePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  const { data: season } = await supabase.from('seasons').select('id, number').eq('is_current', true).maybeSingle();

  const { data: rows } = season
    ? await supabase
        .from('season_clubs')
        .select('*, clubs(name, short_name, primary_color, secondary_color)')
        .eq('season_id', season.id)
    : { data: [] };

  const table = [...(rows ?? [])].sort((a, b) =>
    b.points - a.points || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf
  );

  return (
    <main className="min-h-screen bg-[#0a110c] text-[#e7f0ea]">
      <header className="border-b border-white/10 bg-[#0d160f]">
        <div className="max-w-3xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg grid place-items-center font-bold" style={{ background: club.primary_color, color: club.secondary_color }}>{club.short_name}</div>
            <h1 className="text-lg font-bold">{club.name}</h1>
          </div>
          <nav className="flex flex-wrap gap-1 text-sm justify-end">
            <Link href="/dashboard" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Состав</Link>
            <Link href="/dashboard/tactics" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Тактика</Link>
            <Link href="/dashboard/rules" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Замены</Link>
            <Link href="/dashboard/market" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Рынок</Link>
            <Link href="/dashboard/training" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Тренировки</Link>
            <Link href="/dashboard/match" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Матч</Link>
            <Link href="/dashboard/table" className="px-3 py-1.5 rounded-lg bg-white/10 text-white">Таблица</Link>
          </nav>
        </div>
      </header>

      <div className="max-w-3xl mx-auto px-4 py-6">
        <h2 className="text-sm uppercase tracking-wider text-[#8fb59d] mb-4">
          Турнирная таблица{season ? ` · сезон ${season.number}` : ''}
        </h2>

        {table.length === 0 ? (
          <p className="text-[#8fb59d] text-sm">Пока нет сыгранных матчей. Сыграй первый матч!</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full text-sm">
              <thead className="bg-[#12211a] text-[#8fb59d] text-xs uppercase">
                <tr>
                  <th className="text-left px-3 py-2 font-medium">#</th>
                  <th className="text-left px-3 py-2 font-medium">Клуб</th>
                  <th className="px-2 py-2 font-medium" title="Игры">И</th>
                  <th className="px-2 py-2 font-medium" title="Победы">В</th>
                  <th className="px-2 py-2 font-medium" title="Ничьи">Н</th>
                  <th className="px-2 py-2 font-medium" title="Поражения">П</th>
                  <th className="px-2 py-2 font-medium" title="Забито-Пропущено">З-П</th>
                  <th className="px-2 py-2 font-medium" title="Разница">±</th>
                  <th className="px-2 py-2 font-medium" title="Очки">О</th>
                </tr>
              </thead>
              <tbody>
                {table.map((r, i) => {
                  const c = r.clubs as unknown as { name: string; short_name: string; primary_color: string; secondary_color: string };
                  const mine = r.club_id === club.id;
                  const diff = r.gf - r.ga;
                  return (
                    <tr key={r.club_id} className={`border-t border-white/5 ${mine ? 'bg-emerald-500/10' : 'hover:bg-white/5'}`}>
                      <td className="px-3 py-2 text-[#8fb59d] tabular-nums">{i + 1}</td>
                      <td className="px-3 py-2">
                        <span className="inline-flex items-center gap-2">
                          <span className="w-6 h-6 rounded grid place-items-center text-[10px] font-bold" style={{ background: c.primary_color, color: c.secondary_color }}>{c.short_name}</span>
                          {c.name}{mine && <span className="text-[10px] text-emerald-400">(ты)</span>}
                        </span>
                      </td>
                      <td className="px-2 py-2 text-center tabular-nums">{r.played}</td>
                      <td className="px-2 py-2 text-center tabular-nums">{r.won}</td>
                      <td className="px-2 py-2 text-center tabular-nums">{r.drawn}</td>
                      <td className="px-2 py-2 text-center tabular-nums">{r.lost}</td>
                      <td className="px-2 py-2 text-center tabular-nums text-[#8fb59d]">{r.gf}-{r.ga}</td>
                      <td className="px-2 py-2 text-center tabular-nums">{diff > 0 ? `+${diff}` : diff}</td>
                      <td className="px-2 py-2 text-center tabular-nums font-bold">{r.points}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </main>
  );
}
