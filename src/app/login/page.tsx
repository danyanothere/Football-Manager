import Image from 'next/image';
import { signIn, signUp } from './actions';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; mode?: string }>;
}) {
  const { error, mode } = await searchParams;
  const isSignup = mode === 'signup';

  const input = 'w-full rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] px-4 py-2.5 text-sm outline-none focus:border-[var(--accent)] placeholder:text-[var(--text-muted)]';
  const label = 'block text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-1.5';

  return (
    <main className="min-h-screen grid lg:grid-cols-[52fr_48fr]">
      {/* ЛЕВО — футбольная атмосфера */}
      <div className="relative hidden lg:flex flex-col justify-between p-14 overflow-hidden"
        style={{ background: 'radial-gradient(120% 90% at 20% 10%, #123123, #0a1611 60%, #070f0b)' }}>
        {/* Крупная приглушённая геометрия поля */}
        <svg className="absolute inset-0 w-full h-full" viewBox="0 0 600 800" preserveAspectRatio="xMidYMid slice" aria-hidden>
          <g fill="none" stroke="#ffffff" strokeOpacity="0.06" strokeWidth="2">
            <circle cx="300" cy="400" r="210" />
            <line x1="-50" y1="400" x2="650" y2="400" />
            <circle cx="300" cy="400" r="6" fill="#ffffff" fillOpacity="0.08" stroke="none" />
            <rect x="120" y="150" width="360" height="120" rx="4" />
            <rect x="120" y="530" width="360" height="120" rx="4" />
          </g>
          {/* один путь передачи */}
          <g stroke="#29e68c" strokeOpacity="0.28" strokeWidth="2.5" fill="none" strokeDasharray="2 10" strokeLinecap="round">
            <path d="M180 560 C 260 470, 340 470, 300 400 S 360 300, 430 250" />
          </g>
          <circle cx="180" cy="560" r="5" fill="#29e68c" fillOpacity="0.5" />
          <circle cx="430" cy="250" r="5" fill="#29e68c" fillOpacity="0.5" />
          <circle cx="300" cy="400" r="4" fill="#29e68c" fillOpacity="0.35" />
        </svg>

        <div className="relative flex items-center gap-3">
          <Image src="/img/logo.png" alt="ClubSync" width={40} height={40} className="rounded-lg object-contain" />
          <span className="font-display text-xl font-extrabold tracking-tight">Club<span className="text-[var(--accent)]">Sync</span></span>
        </div>

        <div className="relative">
          <h1 className="font-display text-5xl font-bold leading-[1.05] mb-4">
            ТВОЙ КЛУБ.<br /><span className="text-[var(--accent)]">ТВОИ РЕШЕНИЯ.</span>
          </h1>
          <p className="text-[var(--text-secondary)] max-w-sm text-[15px] leading-relaxed">
            Собери команду, настрой тактику, развивай игроков и соревнуйся с другими менеджерами.
          </p>
        </div>

        <p className="relative text-xs text-[var(--text-muted)] max-w-sm">
          Асинхронный многопользовательский менеджер — матчи идут на сервере по расписанию.
        </p>
      </div>

      {/* ПРАВО — форма */}
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-[400px]">
          <div className="lg:hidden flex items-center gap-2 mb-8">
            <Image src="/img/logo.png" alt="ClubSync" width={34} height={34} className="rounded-lg object-contain" />
            <span className="font-display text-lg font-extrabold tracking-tight">Club<span className="text-[var(--accent)]">Sync</span></span>
          </div>

          <h2 className="font-display text-[26px] font-semibold mb-1">{isSignup ? 'Создай аккаунт' : 'С возвращением'}</h2>
          <p className="text-sm text-[var(--text-secondary)] mb-7">{isSignup ? 'Начни карьеру менеджера' : 'Войди в ClubSync'}</p>

          {error && (
            <div className="mb-4 rounded-[var(--radius-sm)] bg-red-500/15 border border-red-500/30 px-4 py-3 text-sm text-red-200">{error}</div>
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

            <button formAction={isSignup ? signUp : signIn} className="btn btn-primary w-full">
              {isSignup ? 'Продолжить' : 'Войти'}
            </button>
          </form>

          <p className="text-center text-sm text-[var(--text-secondary)] mt-6">
            {isSignup
              ? <>Уже есть аккаунт? <a href="/login" className="text-[var(--accent)] hover:underline">Войти</a></>
              : <>Нет аккаунта? <a href="/login?mode=signup" className="text-[var(--accent)] hover:underline">Создать аккаунт</a></>}
          </p>
        </div>
      </div>
    </main>
  );
}
