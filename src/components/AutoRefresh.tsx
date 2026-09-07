'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

// Держит серверные данные свежими без F5: подписка на изменения fixtures/
// notifications (realtime) + мягкий polling-фолбэк. Монтируется только там,
// где мы ждём смены состояния (гейт, ожидание соперника, расчёт).
export default function AutoRefresh({ intervalMs = 4000, clubId }: { intervalMs?: number; clubId?: string | null }) {
  const router = useRouter();
  useEffect(() => {
    const supabase = createClient();
    const ch = supabase
      .channel(`fixtures-watch-${clubId ?? 'anon'}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'fixtures' }, () => router.refresh())
      .subscribe();
    const t = setInterval(() => router.refresh(), intervalMs); // фолбэк, если realtime выключен
    return () => { clearInterval(t); supabase.removeChannel(ch); };
  }, [router, intervalMs, clubId]);
  return null;
}
