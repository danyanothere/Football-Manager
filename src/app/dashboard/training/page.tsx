import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { overall, type Player } from '@/lib/game/types';
import { trainPlayer } from './actions';
import { trainCost } from '@/lib/game/training';

const POS_LABEL: Record<string, string> = { GK: 'ВРТ', DEF: 'ЗАЩ', MID: 'ПЗЩ', FWD: 'НАП' };
const ATTR_LABEL: Record<string, string> = {
  pace: 'Скорость', shooting: 'Удар', passing: 'Пас', dribbling: 'Дриблинг',
  defending: 'Отбор', physical: 'Физика', goalkeeping: 'Вратарь',
};
const money = (n: number) => '€' + Number(n).toLocaleString('ru-RU');

export default async function TrainingPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  const { data: squadRaw } = await supabase.from('players').select('*').eq('club_id', club.id);
  const order = { GK: 0, DEF: 1, MID: 2, FWD: 3 } as const;
  const squad = ((squadRaw ?? []) as Player[]).sort((a, b) => order[a.position] - order[b.position] || overall(b) - overall(a));

  const attrs = ['pace', 'shooting', 'passing', 'dribbling', 'defending', 'physical', 'goalkeeping'] as const;

  return (
    <div className="max-w-5xl mx-auto px-4 md:px-8 py-6 md:py-8">
      <div className="flex items-end justify-between mb-1">
        <h1 className="font-display text-3xl font-semibold">Тренировки</h1>
        <span className="text-sm text-[var(--accent)] tabular">{money(club.budget)}</span>
      </div>
      <div>
        <p className="text-sm text-[var(--muted)] mb-5">Выбери игрока и характеристику — она вырастет на +1. Цена растёт с уровнем навыка.</p>
        {error && <div className="mb-4 rounded-lg bg-red-500/15 border border-red-500/30 px-3 py-2 text-sm text-red-200">{error}</div>}

        <div className="space-y-2">
          {squad.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-[#12211a] border border-white/10 px-4 py-3">
              <span className="text-[10px] font-semibold text-[#8fb59d] w-8">{POS_LABEL[p.position]}</span>
              <span className="font-semibold min-w-[140px]">{p.first_name} {p.last_name}</span>
              <span className="text-xs font-bold">OVR {overall(p)}</span>
              <div className="flex-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-[#8fb59d]">
                {attrs.filter((a) => a !== 'goalkeeping' || p.position === 'GK').map((a) => (
                  <span key={a}>{ATTR_LABEL[a]}: <b className="text-[#e7f0ea]">{p[a]}</b></span>
                ))}
              </div>
              <form action={trainPlayer} className="flex items-center gap-2">
                <input type="hidden" name="player_id" value={p.id} />
                <select name="attribute" defaultValue={p.position === 'GK' ? 'goalkeeping' : 'shooting'}
                  className="rounded-lg bg-[#0d160f] border border-white/10 px-2 py-1.5 text-xs outline-none focus:border-emerald-500">
                  {attrs.filter((a) => a !== 'goalkeeping' || p.position === 'GK').map((a) => (
                    <option key={a} value={a}>{ATTR_LABEL[a]} (от {money(trainCost(p[a]))})</option>
                  ))}
                </select>
                <button className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#07120b] font-semibold px-3 py-1.5 text-xs">Тренировать +1</button>
              </form>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
