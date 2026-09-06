import { redirect } from 'next/navigation';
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
    <div className="max-w-3xl mx-auto px-4 md:px-8 py-6 md:py-8">
      <h1 className="font-display text-3xl font-semibold mb-5">
        Таблица{season ? ` · сезон ${season.number}` : ''}
      </h1>
      <div>
        {table.length === 0 ? (
          <p className="text-[var(--muted)] text-sm">Пока нет сыгранных матчей. Сыграй первый матч!</p>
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
    </div>
  );
}
