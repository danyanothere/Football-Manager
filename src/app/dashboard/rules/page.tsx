import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import RulesEditor from '@/components/RulesEditor';
import { deleteRule, toggleRule } from './actions';

const COND_LABEL: Record<string, string> = {
  injury: 'Травма', red_card: 'Красная карточка',
  losing_after: 'Проигрываю после', winning_after: 'Выигрываю после', minute: 'На минуте',
};
const POS_LABEL: Record<string, string> = { GK: 'вратаря', DEF: 'защитника', MID: 'полузащитника', FWD: 'нападающего' };

export default async function RulesPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  const { data: lineup } = await supabase
    .from('lineup_slots')
    .select('is_starter, players(id, first_name, last_name, position)')
    .eq('club_id', club.id);

  const players = (lineup ?? []).map((l) => {
    const p = l.players as unknown as { id: string; first_name: string; last_name: string; position: string };
    return { id: p.id, name: `${p.first_name} ${p.last_name}`, position: p.position, is_starter: l.is_starter };
  });
  const nameById = new Map(players.map((p) => [p.id, p.name]));

  const { data: rules } = await supabase
    .from('sub_rules').select('*').eq('club_id', club.id).order('priority');

  function describe(r: {
    condition: string; minute: number | null; out_player_id: string | null;
    out_position: string | null; in_player_id: string | null;
  }) {
    let ifPart = COND_LABEL[r.condition] ?? r.condition;
    if (['losing_after', 'winning_after', 'minute'].includes(r.condition)) ifPart += ` ${r.minute}'`;
    let outPart = 'травмированного';
    if (r.out_player_id) outPart = nameById.get(r.out_player_id) ?? 'игрока';
    else if (r.out_position) outPart = POS_LABEL[r.out_position] ?? r.out_position;
    const inPart = r.in_player_id ? (nameById.get(r.in_player_id) ?? 'запасного') : 'запасного той же позиции';
    return { ifPart, outPart, inPart };
  }

  return (
    <main className="min-h-screen bg-[#0a110c] text-[#e7f0ea]">
      <header className="border-b border-white/10 bg-[#0d160f]">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg grid place-items-center font-bold" style={{ background: club.primary_color, color: club.secondary_color }}>{club.short_name}</div>
            <h1 className="text-lg font-bold">{club.name}</h1>
          </div>
          <nav className="flex flex-wrap gap-1 text-sm justify-end">
            <Link href="/dashboard" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Состав</Link>
            <Link href="/dashboard/tactics" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Тактика</Link>
            <Link href="/dashboard/rules" className="px-3 py-1.5 rounded-lg bg-white/10 text-white">Замены</Link>
            <Link href="/dashboard/market" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Рынок</Link>
            <Link href="/dashboard/training" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Тренировки</Link>
            <Link href="/dashboard/match" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Матч</Link>
            <Link href="/dashboard/table" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Таблица</Link>
          </nav>
        </div>
      </header>

      <div className="max-w-4xl mx-auto px-4 py-6 grid lg:grid-cols-[1.2fr_1fr] gap-6">
        {/* Список правил */}
        <div>
          <h2 className="text-sm uppercase tracking-wider text-[#8fb59d] mb-1">Правила замен</h2>
          <p className="text-xs text-[#8fb59d] mb-4">Движок применяет их автоматически по ходу матча — тебе не нужно следить.</p>

          {(!rules || rules.length === 0) ? (
            <p className="text-sm text-[#8fb59d] bg-[#12211a] border border-white/10 rounded-xl p-4">
              Пока нет правил. Добавь первое справа — например «если травма → выпустить запасного той же позиции».
            </p>
          ) : (
            <ul className="space-y-2">
              {rules.map((r) => {
                const d = describe(r);
                return (
                  <li key={r.id} className={`rounded-xl border p-3 ${r.is_active ? 'bg-[#12211a] border-white/10' : 'bg-[#0d160f] border-white/5 opacity-60'}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="text-sm">
                        <span className="inline-block rounded bg-amber-500/20 text-amber-300 px-2 py-0.5 text-[11px] font-semibold mr-1">ЕСЛИ {d.ifPart}</span>
                        <span className="text-[#8fb59d]">→ убрать</span> <b>{d.outPart}</b>, <span className="text-[#8fb59d]">выпустить</span> <b>{d.inPart}</b>
                        <div className="text-[10px] text-[#8fb59d] mt-1">приоритет {r.priority}</div>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <form action={toggleRule}>
                          <input type="hidden" name="id" value={r.id} />
                          <input type="hidden" name="is_active" value={String(r.is_active)} />
                          <button className="text-[11px] px-2 py-1 rounded border border-white/10 text-[#8fb59d] hover:text-white">{r.is_active ? 'Выкл' : 'Вкл'}</button>
                        </form>
                        <form action={deleteRule}>
                          <input type="hidden" name="id" value={r.id} />
                          <button className="text-[11px] px-2 py-1 rounded border border-red-500/30 text-red-300 hover:bg-red-500/10">Удалить</button>
                        </form>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Редактор */}
        <RulesEditor players={players} />
      </div>
    </main>
  );
}
