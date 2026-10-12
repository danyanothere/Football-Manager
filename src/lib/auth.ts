// Текущий пользователь, один раз на запрос. getUser() ходит на сервер Auth,
// поэтому layout и страница не должны вызывать его повторно (React cache
// дедуплицирует вызовы в рамках одного серверного рендера).
import 'server-only';
import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';

export const getCurrentUser = cache(async () => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user;
});
