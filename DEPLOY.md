# Деплой на Vercel — пошагово

## 1. Импорт проекта
1. Зайди на **vercel.com** → **Add New → Project**
2. Выбери репозиторий **danyanothere/Football-Manager**
3. Framework определится сам (Next.js). Пока **не жми Deploy** — сначала переменные (шаг 2).

## 2. Переменные окружения (Environment Variables)
Добавь эти 4 переменные (Settings → Environment Variables), значения — из Supabase (Settings → API):

| Имя | Значение |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://ypfjsfznmgrhhnawhyco.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | твой publishable-ключ (`sb_publishable_...`) |
| `SUPABASE_SERVICE_ROLE_KEY` | твой secret-ключ (`sb_secret_...`) |
| `CRON_SECRET` | `3eb626ddf1c6ec19a1a63662b83b6fd1678b5132658ddb2c` |

После этого — **Deploy**.

> ⚠️ Секретный ключ Supabase светился в переписке — после деплоя перевыпусти его
> (Supabase → Settings → API → Reset service_role) и обнови значение в Vercel и в `.env.local`.

## 3. Частые матчи (планировщик каждую минуту)
Vercel на бесплатном плане запускает свой cron лишь раз в сутки. Чтобы матчи
шли часто — подключи бесплатный внешний пингер, который дёргает наш эндпоинт:

1. Зайди на **cron-job.org** (бесплатно, регистрация за минуту)
2. **Create cronjob**:
   - **URL:** `https://ТВОЙ-ДОМЕН.vercel.app/api/cron/tick?key=3eb626ddf1c6ec19a1a63662b83b6fd1678b5132658ddb2c`
   - **Schedule:** Every 1 minute (каждую минуту)
   - Сохрани
3. Готово — теперь каждый матч играется автоматически, как только наступает его время,
   даже если у всех закрыт браузер.

> Проверить вручную можно, открыв этот URL в браузере — вернётся JSON вида
> `{"ok":true,"played":N}` (N — сколько матчей сыграно за этот запуск).

## 4. Как начать сезон
В приложении: **Матч → Запустить сезон**. Создастся расписание (каждый с каждым),
матчи расставятся во времени и будут играться сами по расписанию.
