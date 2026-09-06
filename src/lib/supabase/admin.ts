// Админ-клиент Supabase с СЕКРЕТНЫМ ключом (service_role).
// ТОЛЬКО для серверного кода: планировщик матчей, симуляция, сиды.
// Обходит RLS — никогда не импортировать в клиентские компоненты.
import { createClient } from '@supabase/supabase-js';

export function createAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}
