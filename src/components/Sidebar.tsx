'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { signOut } from '@/app/login/actions';

type Club = { name: string; short_name: string; primary_color: string; secondary_color: string; budget: number };

const NAV = [
  { href: '/dashboard', label: 'Состав', icon: '👥', exact: true },
  { href: '/dashboard/lineup', label: 'Расстановка', icon: '📋' },
  { href: '/dashboard/tactics', label: 'Тактика', icon: '🎯' },
  { href: '/dashboard/rules', label: 'Замены', icon: '🔄' },
  { href: '/dashboard/market', label: 'Рынок', icon: '💰' },
  { href: '/dashboard/training', label: 'Тренировки', icon: '🏋️' },
  { href: '/dashboard/match', label: 'Матч', icon: '⚽' },
  { href: '/dashboard/table', label: 'Таблица', icon: '🏆' },
];

const money = (n: number) => '€' + Number(n).toLocaleString('ru-RU');

export default function Sidebar({ club }: { club: Club | null }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(href + '/');

  const nav = (
    <nav className="flex-1 px-3 py-2 space-y-1 overflow-y-auto">
      {NAV.map((n) => {
        const active = isActive(n.href, n.exact);
        return (
          <Link key={n.href} href={n.href} onClick={() => setOpen(false)}
            className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
              active
                ? 'bg-[var(--accent)]/15 text-[var(--text)] shadow-[inset_2px_0_0_var(--accent)]'
                : 'text-[var(--muted)] hover:text-[var(--text)] hover:bg-white/5'
            }`}>
            <span className="text-lg w-6 text-center">{n.icon}</span>
            <span>{n.label}</span>
          </Link>
        );
      })}
    </nav>
  );

  const brand = (
    <div className="px-4 py-4 border-b border-[var(--line)]">
      {club ? (
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl grid place-items-center font-bold text-base font-display shadow-lg shrink-0"
            style={{ background: club.primary_color, color: club.secondary_color }}>
            {club.short_name}
          </div>
          <div className="min-w-0">
            <div className="font-display font-semibold leading-tight truncate">{club.name}</div>
            <div className="text-xs text-[var(--accent)] tabular">{money(club.budget)}</div>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2 font-display text-lg font-semibold">
          <span>⚽</span> FM
        </div>
      )}
    </div>
  );

  const footer = (
    <div className="px-3 py-3 border-t border-[var(--line)]">
      <form action={signOut}>
        <button className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-[var(--muted)] hover:text-[var(--text)] hover:bg-white/5">
          <span className="text-lg w-6 text-center">🚪</span> Выйти
        </button>
      </form>
    </div>
  );

  return (
    <>
      {/* Мобильная шапка */}
      <div className="md:hidden sticky top-0 z-30 flex items-center justify-between px-4 h-14 bg-[var(--bg-elev)] border-b border-[var(--line)]">
        <div className="flex items-center gap-2 font-display font-semibold">
          {club ? (
            <span className="w-8 h-8 rounded-lg grid place-items-center text-xs font-bold" style={{ background: club.primary_color, color: club.secondary_color }}>{club.short_name}</span>
          ) : <span>⚽</span>}
          <span className="truncate max-w-[160px]">{club?.name ?? 'Football Manager'}</span>
        </div>
        <button onClick={() => setOpen(true)} className="p-2 -mr-2 text-[var(--text)]" aria-label="Меню">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
        </button>
      </div>

      {/* Оверлей для мобильного меню */}
      {open && <div className="md:hidden fixed inset-0 z-40 bg-black/60" onClick={() => setOpen(false)} />}

      {/* Сайдбар */}
      <aside className={`
        fixed md:sticky top-0 z-50 md:z-auto h-screen md:h-screen w-64 shrink-0
        bg-[var(--bg-elev)] border-r border-[var(--line)] flex flex-col
        transition-transform duration-200
        ${open ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
      `}>
        <div className="hidden md:flex items-center gap-2 px-4 pt-4 pb-1 font-display font-semibold tracking-wide text-[var(--muted)] text-xs uppercase">
          <span>⚽</span> Football Manager
        </div>
        {brand}
        {nav}
        {footer}
      </aside>
    </>
  );
}
