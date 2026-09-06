import Image from 'next/image';
import { signIn, signUp } from './actions';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; mode?: string }>;
}) {
  const { error, mode } = await searchParams;
  const isSignup = mode === 'signup';

  const input = 'w-full rounded-xl bg-[var(--bg)] border border-[var(--line)] px-4 py-3 text-sm outline-none focus:border-[var(--accent)] placeholder:text-[var(--muted)]/60';
  const label = 'block text-[11px] uppercase tracking-wider text-[var(--muted)] mb-1.5';

  return (
    <main className="min-h-screen grid lg:grid-cols-2">
      {/* Левая часть — атмосфера */}
      <div className="relative hidden lg:flex flex-col justify-between p-12 overflow-hidden"
        style={{ background: 'linear-gradient(160deg, #0b1f14, #06100b)' }}>
        <div className="absolute inset-0 opacity-[0.07]"
          style={{ backgroundImage: 'repeating-linear-gradient(90deg, #fff 0 2px, transparent 2px 84px)' }} />
        <div className="relative flex items-center gap-3">
          <Image src="/img/logo.png" alt="ClubSync" width={40} height={40} className="rounded-lg object-contain" />
          <span className="font-display text-xl font-extrabold tracking-tight">Club<span className="text-[var(--accent)]">Sync</span></span>
        </div>
        <div className="relative">
          <h1 className="font-display text-6xl font-bold leading-[0.95] mb-4">
            ПОСТРОЙ<br /><span className="text-[var(--accent)]">СВОЮ</span><br />ИМПЕРИЮ
          </h1>
          <p className="text-[var(--muted)] max-w-sm">
            Управляй клубом, покупай игроков, задавай тактику и условные замены.
            Матчи идут на сервере — даже когда браузер закрыт.
          </p>
        </div>
        <div className="relative flex gap-6 text-sm text-[var(--muted)]">
          <span><b className="text-[var(--text)] font-display text-lg">38</b> схем</span>
          <span><b className="text-[var(--text)] font-display text-lg">1500+</b> игроков</span>
          <span><b className="text-[var(--text)] font-display text-lg">90&apos;</b> симуляция</span>
        </div>
      </div>

      {/* Правая часть — форма */}
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="lg:hidden flex flex-col items-center text-center mb-8">
            <Image src="/img/logo.png" alt="ClubSync" width={64} height={64} className="rounded-xl object-contain mb-2" />
            <h1 className="font-display text-2xl font-extrabold tracking-tight">Club<span className="text-[var(--accent)]">Sync</span></h1>
          </div>

          <h2 className="font-display text-3xl font-semibold mb-1">
            {isSignup ? 'Создай клуб' : 'С возвращением'}
          </h2>
          <p className="text-sm text-[var(--muted)] mb-6">
            {isSignup ? 'Заведи аккаунт менеджера и основай клуб' : 'Войди в кабинет менеджера'}
          </p>

          {error && (
            <div className="mb-4 rounded-xl bg-red-500/15 border border-red-500/30 px-4 py-3 text-sm text-red-200">
              {error}
            </div>
          )}

          <form className="space-y-4">
            {isSignup && (
              <div>
                <label className={label}>Имя менеджера</label>
                <input name="username" required className={input} placeholder="manager_01" />
              </div>
            )}
            <div>
              <label className={label}>Email</label>
              <input name="email" type="email" required className={input} placeholder="you@mail.com" />
            </div>
            <div>
              <label className={label}>Пароль</label>
              <input name="password" type="password" required minLength={6} className={input} placeholder="••••••" />
            </div>

            <button
              formAction={isSignup ? signUp : signIn}
              className="w-full rounded-xl bg-[var(--accent)] hover:brightness-110 text-[#06100b] font-semibold py-3 text-sm shadow-lg shadow-emerald-500/20">
              {isSignup ? 'Создать аккаунт →' : 'Войти →'}
            </button>
          </form>

          <p className="text-center text-sm text-[var(--muted)] mt-6">
            {isSignup ? (
              <>Уже есть аккаунт? <a href="/login" className="text-[var(--accent)] hover:underline">Войти</a></>
            ) : (
              <>Нет аккаунта? <a href="/login?mode=signup" className="text-[var(--accent)] hover:underline">Регистрация</a></>
            )}
          </p>
        </div>
      </div>
    </main>
  );
}
