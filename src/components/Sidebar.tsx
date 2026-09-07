'use client';

import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useEffect } from 'react';
import { LayoutDashboard, Users, ClipboardList, Target, Repeat, Coins, Dumbbell, Goal, Trophy, Wallet, ShieldCheck, LogOut, Menu, X, CalendarDays, Inbox, Swords } from 'lucide-react';
import { signOut } from '@/app/login/actions';
import { createClient } from '@/lib/supabase/client';
import { ClubBadge, type BadgeShape, type BadgeStyle } from './ui';

type Club = { name: string; short_name: string; primary_color: string; secondary_color: string; budget: number; badge_shape?: string; badge_style?: string };

const NAV = [
  { href: '/dashboard/overview', label: 'Обзор', Icon: LayoutDashboard },
  { href: '/dashboard', label: 'Состав', Icon: Users, exact: true },
  { href: '/dashboard/lineup', label: 'Расстановка', Icon: ClipboardList },
  { href: '/dashboard/tactics', label: 'Тактика', Icon: Target },
  { href: '/dashboard/rules', label: 'Замены', Icon: Repeat },
  { href: '/dashboard/market', label: 'Рынок', Icon: Coins },
  { href: '/dashboard/training', label: 'Тренировки', Icon: Dumbbell },
  { href: '/dashboard/match', label: 'Матч', Icon: Goal },
  { href: '/dashboard/calendar', label: 'Календарь', Icon: CalendarDays },
  { href: '/dashboard/challenges', label: 'Вызовы', Icon: Swords },
  { href: '/dashboard/table', label: 'Таблица', Icon: Trophy },
  { href: '/dashboard/inbox', label: 'Входящие', Icon: Inbox, badgeKey: 'unread' as const },
  { href: '/dashboard/finance', label: 'Финансы', Icon: Wallet },
];

const money = (n: number) => '€' + Number(n).toLocaleString('ru-RU');

export default function Sidebar({ club, isAdmin, userId, unreadCount = 0 }: { club: Club | null; isAdmin?: boolean; userId?: string | null; unreadCount?: number }) {
  const nav_items = isAdmin ? [...NAV, { href: '/dashboard/admin', label: 'Админ', Icon: ShieldCheck }] : NAV;
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const unread = unreadCount;

  // Realtime: новое уведомление — сигнал «данные изменились», перечитываем
  // серверный счётчик (realtime не источник истины). Требует включённого
  // Realtime на таблице notifications в Supabase; иначе просто ничего не делает.
  useEffect(() => {
    if (!userId) return;
    const supabase = createClient();
    const ch = supabase
      .channel(`notif-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
        () => router.refresh())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [userId, router]);

  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(href + '/');

  const brandLogo = (
    <div className="flex items-center gap-3 px-5 pt-5 pb-4">
      <Image src="/img/logo.png" alt="ClubSync" width={36} height={36} className="rounded-lg object-contain" />
      <span className="font-display text-[17px] font-extrabold tracking-tight">
        Club<span className="text-[var(--accent)]">Sync</span>
      </span>
    </div>
  );

  const clubCard = club && (
    <div className="mx-3 mb-3 rounded-[var(--radius-md)] bg-[var(--surface-2)] border border-[var(--border)] p-3 flex items-center gap-3">
      <ClubBadge short={club.short_name} primary={club.primary_color} secondary={club.secondary_color} size={40}
        shape={(club.badge_shape ?? 'shield') as BadgeShape} style={(club.badge_style ?? 'split') as BadgeStyle} />
      <div className="min-w-0">
        <div className="font-semibold text-sm leading-tight truncate">{club.name}</div>
        <Link href="/dashboard/finance" className="text-xs text-[var(--accent)] tabular mt-0.5 hover:underline inline-block">{money(club.budget)}</Link>
      </div>
    </div>
  );

  const nav = (
    <nav className="flex-1 px-3 space-y-0.5 overflow-y-auto">
      {nav_items.map((n) => {
        const active = isActive(n.href, n.exact);
        return (
          <Link key={n.href} href={n.href} onClick={() => setOpen(false)}
            className={`relative flex items-center gap-3 rounded-[var(--radius-sm)] px-3 py-2.5 text-sm font-medium transition ${
              active
                ? 'text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]'
            }`}
            style={active ? { background: 'rgba(255,255,255,0.06)' } : undefined}>
            {active && <span className="absolute left-0 top-1/2 -translate-y-1/2 h-5 w-[3px] rounded-full bg-[var(--accent)]" />}
            <n.Icon size={18} className={active ? 'text-[var(--accent)]' : ''} />
            <span className="flex-1">{n.label}</span>
            {'badgeKey' in n && n.badgeKey === 'unread' && unread > 0 && (
              <span className="ml-auto min-w-[18px] h-[18px] px-1 grid place-items-center rounded-full bg-[var(--accent)] text-[11px] font-semibold tabular"
                style={{ color: '#08130d' }}>{unread > 9 ? '9+' : unread}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );

  const footer = (
    <div className="px-3 py-3 border-t border-[var(--border)]">
      <form action={signOut}>
        <button className="w-full flex items-center gap-3 rounded-[var(--radius-sm)] px-3 py-2.5 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]">
          <LogOut size={18} /> Выйти
        </button>
      </form>
    </div>
  );

  return (
    <>
      {/* Мобильная шапка */}
      <div className="md:hidden sticky top-0 z-30 flex items-center justify-between px-4 h-16 bg-[var(--surface)] border-b border-[var(--border)]">
        <div className="flex items-center gap-2 font-display font-bold">
          <Image src="/img/logo.png" alt="ClubSync" width={28} height={28} className="rounded object-contain" />
          <span className="truncate max-w-[160px]">{club?.name ?? 'ClubSync'}</span>
        </div>
        <button onClick={() => setOpen(true)} className="btn btn-ghost btn-sm p-2" aria-label="Меню"><Menu size={22} /></button>
      </div>

      {open && <div className="md:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" onClick={() => setOpen(false)} />}

      <aside className={`
        fixed md:sticky top-0 z-50 md:z-auto h-screen w-64 shrink-0
        bg-[var(--sidebar)] border-r border-[var(--border)] flex flex-col
        transition-transform duration-200
        ${open ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
      `}>
        <div className="md:hidden flex justify-end px-3 pt-3">
          <button onClick={() => setOpen(false)} className="btn btn-ghost btn-sm p-2" aria-label="Закрыть"><X size={20} /></button>
        </div>
        {brandLogo}
        {clubCard}
        {nav}
        {footer}
      </aside>
    </>
  );
}
