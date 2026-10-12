// Текущий пользователь, один раз на запрос.
// getClaims() проверяет подпись JWT ЛОКАЛЬНО (проект подписывает токены ES256,
// публичный ключ кэшируется), без сетевого запроса к серверу Auth на каждый вызов,
// как было с getUser(). Просроченный токен при этом обновляется.
// React cache дедуплицирует вызовы в рамках одного серверного рендера.
import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';

export type AuthUser = { id: string; email?: string };

export const getCurrentUser = cache(async (): Promise<AuthUser | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return null;
  return { id: claims.sub, email: typeof claims.email === 'string' ? claims.email : undefined };
});
