import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { ClubBadge } from '@/components/ui';
import { instantSimulate } from '../actions';
import { Play, Zap, Loader } from 'lucide-react';

type ClubMeta = { name: string; short_name: string; primary_color: string; secondary_color: string };

// Диспетчер состояний матча: направляет в prepare / gate / live / report.
export default async function MatchDispatcher({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: fx } = await supabase
    .from('fixtures')
    .select('id, home_club_id, away_club_id, lifecycle, kind, home:home_club_id(name, short_name, primary_color, secondary_color), away:away_club_id(name, short_name, primary_color, secondary_color)')
    .eq('id', id).maybeSingle();
  if (!fx) redirect('/dashboard');

  // Завершённый матч — это ОТЧЁТ, а не старт нового матча.
  if (fx.lifecycle === 'published') redirect(`/dashboard/match/${id}/report`);

  const { data: myClub } = await supabase.from('clubs').select('id').eq('owner_id', user.id).maybeSingle();
  const isParticipant = myClub && (fx.home_club_id === myClub.id || fx.away_club_id === myClub.id);
  if (!isParticipant) redirect('/dashboard/match'); // чужой незавершённый матч не показываем

  // Ещё не готов — готовим состав в Матч-центре.
  if (['scheduled', 'waiting'].includes(fx.lifecycle)) redirect('/dashboard/match');

  const home = fx.home as unknown as ClubMeta;
  const away = fx.away as unknown as ClubMeta;

  // Идёт расчёт
  if (fx.lifecycle === 'simulating') {
    return (
      <div className="app-content max-w-[560px]">
        <MatchHead home={home} away={away} />
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <Loader size={26} className="animate-spin text-[var(--accent)]" />
          <p className="text-sm text-[var(--text-muted)]">Матч рассчитывается…</p>
        </div>
      </div>
    );
  }

  // simulated_hidden → «Матч готов»: Смотреть или Симулировать мгновенно
  return (
    <div className="app-content max-w-[560px]">
      <div className="rounded-[var(--radius-lg)] border border-[var(--border)] overflow-hidden"
        style={{ background: 'linear-gradient(160deg, var(--surface-2), var(--surface))' }}>
        <div className="px-6 py-3 border-b border-[var(--border)]"><span className="eyebrow">Матч готов</span></div>
        <div className="px-8 py-9">
          <MatchHead home={home} away={away} plain />
          <p className="text-center text-sm text-[var(--text-muted)] mt-2 mb-6">Как хочешь узнать результат?</p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link href={`/dashboard/match/${id}/live`} className="btn btn-primary flex-1 justify-center"><Play size={16} /> Смотреть матч</Link>
            <form action={instantSimulate} className="flex-1">
              <input type="hidden" name="fixtureId" value={id} />
              <button className="btn btn-secondary w-full justify-center"><Zap size={16} /> Симулировать мгновенно</button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

function MatchHead({ home, away, plain }: { home: ClubMeta; away: ClubMeta; plain?: boolean }) {
  return (
    <div className={`grid grid-cols-[1fr_auto_1fr] items-center gap-6 ${plain ? '' : 'mb-6'}`}>
      {[home, away].map((t, i) => (
        <div key={i} className={`flex flex-col items-center gap-2 text-center ${i === 0 ? '' : 'order-3'}`}>
          <ClubBadge short={t.short_name} primary={t.primary_color} secondary={t.secondary_color} size={56} />
          <div className="font-semibold text-sm">{t.name}</div>
        </div>
      ))}
      <div className="order-2 stat-num text-2xl text-[var(--text-muted)] tracking-widest">VS</div>
    </div>
  );
}
