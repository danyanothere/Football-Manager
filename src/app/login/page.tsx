import { signIn, signUp } from './actions';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; mode?: string }>;
}) {
  const { error, mode } = await searchParams;
  const isSignup = mode === 'signup';

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#0a110c] text-[#e7f0ea] p-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="text-4xl mb-2">⚽</div>
          <h1 className="text-2xl font-bold tracking-tight">Football Manager</h1>
          <p className="text-sm text-[#8fb59d] mt-1">
            {isSignup ? 'Создай аккаунт менеджера' : 'Вход в кабинет менеджера'}
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-lg bg-red-500/15 border border-red-500/30 px-3 py-2 text-sm text-red-200">
            {error}
          </div>
        )}

        <form className="space-y-3 bg-[#12211a] border border-white/10 rounded-xl p-5">
          {isSignup && (
            <div>
              <label className="block text-xs text-[#8fb59d] mb-1">Имя менеджера</label>
              <input
                name="username"
                required
                className="w-full rounded-lg bg-[#0d160f] border border-white/10 px-3 py-2 text-sm outline-none focus:border-emerald-500"
                placeholder="manager_01"
              />
            </div>
          )}
          <div>
            <label className="block text-xs text-[#8fb59d] mb-1">Email</label>
            <input
              name="email"
              type="email"
              required
              className="w-full rounded-lg bg-[#0d160f] border border-white/10 px-3 py-2 text-sm outline-none focus:border-emerald-500"
              placeholder="you@mail.com"
            />
          </div>
          <div>
            <label className="block text-xs text-[#8fb59d] mb-1">Пароль</label>
            <input
              name="password"
              type="password"
              required
              minLength={6}
              className="w-full rounded-lg bg-[#0d160f] border border-white/10 px-3 py-2 text-sm outline-none focus:border-emerald-500"
              placeholder="••••••"
            />
          </div>

          <button
            formAction={isSignup ? signUp : signIn}
            className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#07120b] font-semibold py-2.5 text-sm transition"
          >
            {isSignup ? 'Создать клуб' : 'Войти'}
          </button>
        </form>

        <p className="text-center text-sm text-[#8fb59d] mt-4">
          {isSignup ? (
            <>Уже есть аккаунт? <a href="/login" className="text-emerald-400 hover:underline">Войти</a></>
          ) : (
            <>Нет аккаунта? <a href="/login?mode=signup" className="text-emerald-400 hover:underline">Регистрация</a></>
          )}
        </p>
      </div>
    </main>
  );
}
