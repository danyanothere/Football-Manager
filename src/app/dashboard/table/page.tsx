import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { PageHeader } from '@/components/ui';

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

  const th = 'eyebrow font-semibold py-3 px-2.5 text-center';
  const td = 'py-3 px-2.5 text-center tabular';

  return (
    <div className="app-content max-w-[1120px]">
      <PageHeader title="Турнирная таблица" subtitle={season ? `Сезон ${season.number}` : 'Сезон ещё не начат'} />

      {table.length === 0 ? (
        <p className="text-[var(--text-muted)] text-sm py-6">Пока нет сыгранных матчей. Запусти сезон в Матч-центре.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-[var(--border)]">
                <th className={`${th} w-10`}>#</th>
                <th className="eyebrow font-semibold py-3 px-2.5 text-left">Клуб</th>
                <th className={th} title="Игры">И</th>
                <th className={th} title="Победы">В</th>
                <th className={th} title="Ничьи">Н</th>
                <th className={th} title="Поражения">П</th>
                <th className={th} title="Забито">ЗМ</th>
                <th className={th} title="Пропущено">ПМ</th>
                <th className={th} title="Разница мячей">РМ</th>
                <th className={`${th} text-[var(--text-secondary)]`} title="Очки">О</th>
              </tr>
            </thead>
            <tbody>
              {table.map((r, i) => {
                const c = r.clubs as unknown as { name: string; short_name: string; primary_color: string; secondary_color: string };
                const mine = r.club_id === club.id;
                const diff = r.gf - r.ga;
                return (
                  <tr key={r.club_id}
                    className="data-row border-b border-[var(--border)] relative"
                    style={mine ? { background: 'var(--accent-soft)' } : undefined}>
                    <td className={`${td} text-[var(--text-muted)] relative`}>
                      {mine && <span className="absolute left-0 top-1/2 -translate-y-1/2 h-6 w-[3px] rounded-full bg-[var(--accent)]" />}
                      {i + 1}
                    </td>
                    <td className="py-3 px-2.5 text-left">
                      <span className="inline-flex items-center gap-2.5">
                        <span className="w-7 h-7 rounded-lg grid place-items-center text-[11px] font-bold shrink-0" style={{ background: c.primary_color, color: c.secondary_color }}>{c.short_name}</span>
                        <span className="font-medium">{c.name}</span>
                        {mine && <span className="text-[10px] text-[var(--accent)] font-semibold uppercase tracking-wide">вы</span>}
                      </span>
                    </td>
                    <td className={`${td} text-[var(--text-secondary)]`}>{r.played}</td>
                    <td className={td}>{r.won}</td>
                    <td className={td}>{r.drawn}</td>
                    <td className={td}>{r.lost}</td>
                    <td className={`${td} text-[var(--text-secondary)]`}>{r.gf}</td>
                    <td className={`${td} text-[var(--text-secondary)]`}>{r.ga}</td>
                    <td className={td}>{diff > 0 ? `+${diff}` : diff}</td>
                    <td className={`${td} stat-num text-[var(--text-primary)] text-base`}>{r.points}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
