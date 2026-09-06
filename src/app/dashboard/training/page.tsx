import { redirect } from 'next/navigation';
import Link from 'next/link';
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
    <main className="min-h-screen bg-[#0a110c] text-[#e7f0ea]">
      <header className="border-b border-white/10 bg-[#0d160f]">
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg grid place-items-center font-bold" style={{ background: club.primary_color, color: club.secondary_color }}>{club.short_name}</div>
            <div>
              <h1 className="text-lg font-bold leading-tight">{club.name}</h1>
              <p className="text-xs text-emerald-400">Бюджет: {money(club.budget)}</p>
            </div>
          </div>
          <nav className="flex gap-1 text-sm flex-wrap">
            <Link href="/dashboard" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Состав</Link>
            <Link href="/dashboard/tactics" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Тактика</Link>
            <Link href="/dashboard/rules" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Замены</Link>
            <Link href="/dashboard/market" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Рынок</Link>
            <Link href="/dashboard/training" className="px-3 py-1.5 rounded-lg bg-white/10 text-white">Тренировки</Link>
            <Link href="/dashboard/match" className="px-3 py-1.5 rounded-lg text-[#8fb59d] hover:text-white hover:bg-white/5">Матч</Link>
          </nav>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 py-6">
        <h2 className="text-sm uppercase tracking-wider text-[#8fb59d] mb-1">Тренировки</h2>
        <p className="text-xs text-[#8fb59d] mb-4">Выбери игрока и характеристику — она вырастет на +1. Цена растёт с уровнем навыка.</p>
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
    </main>
  );
}
