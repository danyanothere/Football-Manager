import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { getCurrentUser } from '@/lib/auth';
import { overall, type Player } from '@/lib/game/types';
import { ClubBadge, MoneyValue, type BadgeShape, type BadgeStyle } from '@/components/ui';
import { ArrowRight } from 'lucide-react';

export default async function WelcomePage() {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const { data: club } = await supabase.from('clubs').select('*').eq('owner_id', user.id).maybeSingle();
  if (!club) redirect('/dashboard');

  const { data: squad } = await supabase.from('players').select('*').eq('club_id', club.id);
  const players = (squad ?? []) as Player[];
  const avgOvr = players.length ? (players.reduce((s, p) => s + overall(p), 0) / players.length) : 0;

  return (
    <div className="min-h-screen grid place-items-center px-4 py-10">
      <div className="w-full max-w-md text-center">
        <div className="eyebrow mb-4">Клуб основан</div>
        <div className="flex justify-center mb-5">
          <ClubBadge short={club.short_name} primary={club.primary_color} secondary={club.secondary_color}
            shape={(club.badge_shape ?? 'shield') as BadgeShape} style={(club.badge_style ?? 'split') as BadgeStyle} size={120} />
        </div>
        <h1 className="font-display text-3xl font-semibold mb-8">{club.name}</h1>

        <div className="grid grid-cols-3 gap-px bg-[var(--border)] rounded-[var(--radius-md)] overflow-hidden mb-8">
          <div className="bg-[var(--surface)] px-3 py-4">
            <div className="stat-num text-lg text-[var(--accent)]"><MoneyValue value={club.budget} /></div>
            <div className="eyebrow mt-1.5">Бюджет</div>
          </div>
          <div className="bg-[var(--surface)] px-3 py-4">
            <div className="stat-num text-lg">{players.length}</div>
            <div className="eyebrow mt-1.5">Игроков</div>
          </div>
          <div className="bg-[var(--surface)] px-3 py-4">
            <div className="stat-num text-lg">{avgOvr.toFixed(1)}</div>
            <div className="eyebrow mt-1.5">Средний OVR</div>
          </div>
        </div>

        <Link href="/dashboard" className="btn btn-primary w-full">
          Перейти к составу <ArrowRight size={16} />
        </Link>
      </div>
    </div>
  );
}
