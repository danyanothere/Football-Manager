import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { ClubBadge } from '@/components/ui';
import AutoRefresh from '@/components/AutoRefresh';
import { watchMatch, instantResult } from '../actions';
import { Play, Zap, Loader, CheckCircle2, Bot, User as UserIcon } from 'lucide-react';

type ClubMeta = { name: string; short_name: string; primary_color: string; secondary_color: string };

function MatchHead({ home, away, friendly }: { home: ClubMeta; away: ClubMeta; friendly?: boolean }) {
  return (
    <>
      {friendly && <div className="text-center mb-3"><span className="eyebrow px-2.5 py-1 rounded-md bg-[var(--surface-2)] border border-[var(--border)]">Товарищеский матч</span></div>}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-6">
        {[home, away].map((t, i) => (
          <div key={i} className={`flex flex-col items-center gap-2 text-center ${i === 0 ? '' : 'order-3'}`}>
            <ClubBadge short={t.short_name} primary={t.primary_color} secondary={t.secondary_color} size={56} />
            <div className="font-semibold text-sm">{t.name}</div>
          </div>
        ))}
        <div className="order-2 stat-num text-2xl text-[var(--text-muted)] tracking-widest">VS</div>
      </div>
    </>
  );
}

// Диспетчер состояний матча — ЕДИНСТВЕННЫЙ источник маршрутизации по lifecycle.
export default async function MatchDispatcher({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');

  const { data: fx } = await supabase
    .from('fixtures')
    .select('id, kind, lifecycle, home_club_id, away_club_id, home:home_club_id(owner_id, name, short_name, primary_color, secondary_color), away:away_club_id(owner_id, name, short_name, primary_color, secondary_color)')
    .eq('id', id).maybeSingle();
  if (!fx) redirect('/dashboard');

  // Завершённый матч = ОТЧЁТ.
  if (fx.lifecycle === 'published') redirect(`/dashboard/match/${id}/report`);

  const { data: myClub } = await supabase.from('clubs').select('id').eq('owner_id', user.id).maybeSingle();
  const isParticipant = myClub && (fx.home_club_id === myClub.id || fx.away_club_id === myClub.id);
  if (!isParticipant) redirect('/dashboard/match');

  if (['scheduled', 'waiting'].includes(fx.lifecycle)) redirect('/dashboard/match');

  const home = fx.home as unknown as ClubMeta;
  const away = fx.away as unknown as ClubMeta;
  const oppHome = fx.away_club_id === myClub!.id; // соперник — home?
  const opp = (oppHome ? fx.home : fx.away) as unknown as { owner_id: string | null };
  const oppIsBot = !opp.owner_id;
  const friendly = fx.kind === 'friendly';

  // Идёт расчёт
  if (fx.lifecycle === 'simulating') {
    return (
      <div className="app-content max-w-[560px]">
        <AutoRefresh clubId={myClub!.id} />
        <div className="rounded-[var(--radius-lg)] border border-[var(--border)] p-8" style={{ background: 'linear-gradient(160deg, var(--surface-2), var(--surface))' }}>
          <MatchHead home={home} away={away} friendly={friendly} />
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <Loader size={26} className="animate-spin text-[var(--accent)]" />
            <p className="text-sm text-[var(--text-muted)]">Матч рассчитывается…</p>
          </div>
        </div>
      </div>
    );
  }

  // READY / SIMULATED_HIDDEN → «Матч готов»: Смотреть или Результат сразу
  return (
    <div className="app-content max-w-[560px]">
      <div className="rounded-[var(--radius-lg)] border border-[var(--border)] overflow-hidden"
        style={{ background: 'linear-gradient(160deg, var(--surface-2), var(--surface))' }}>
        <div className="px-6 py-3 border-b border-[var(--border)] flex items-center gap-2">
          <CheckCircle2 size={15} className="text-[var(--accent)]" />
          <span className="eyebrow text-[var(--accent)]">Соперник готов</span>
          <span className="ml-auto text-[11px] text-[var(--text-muted)] inline-flex items-center gap-1">
            {oppIsBot ? <><Bot size={12} /> BOT</> : <><UserIcon size={12} /> Человек</>}
          </span>
        </div>
        <div className="px-8 py-9">
          <MatchHead home={home} away={away} friendly={friendly} />
          <p className="text-center text-sm text-[var(--text-muted)] mt-3 mb-6">Как хочешь узнать результат?</p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <form action={watchMatch} className="flex-1">
              <input type="hidden" name="fixtureId" value={id} />
              <button className="btn btn-primary w-full justify-center"><Play size={16} /> Смотреть матч</button>
            </form>
            <form action={instantResult} className="flex-1">
              <input type="hidden" name="fixtureId" value={id} />
              <button className="btn btn-secondary w-full justify-center"><Zap size={16} /> Получить результат сразу</button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
