'use client';

// Панель замен во время матча: можно набрать сразу несколько замен и отправить
// их одним действием. Травмированные игроки — наверху, с аптечкой.
import { useState } from 'react';
import { ArrowLeftRight, ArrowRight, BriefcaseMedical, X, Loader, Clock } from 'lucide-react';

export type SubPlayer = { id: string; name: string; pos: string; stamina: number; injured: boolean; yellow: number };
export type SidePanel = { subsUsed: number; onField: SubPlayer[]; bench: SubPlayer[]; pending: { outId: string; inId: string }[] };
type Pair = { outId: string; inId: string };

const MAX_SUBS = 5;
const fitColor = (f: number) => f >= 75 ? 'var(--accent)' : f >= 55 ? 'var(--text-secondary)' : f >= 40 ? '#f2b84b' : 'var(--red)';

export default function SubstitutionPanel({ side, onConfirm, onClose }: {
  side: SidePanel;
  onConfirm: (pairs: Pair[]) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}) {
  const [plan, setPlan] = useState<Pair[]>([]);
  const [selOut, setSelOut] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const all = [...side.onField, ...side.bench];
  const byId = new Map(all.map((p) => [p.id, p]));
  const queued = [...(side.pending ?? []), ...plan];
  const outIds = new Set(queued.map((q) => q.outId));
  const inIds = new Set(queued.map((q) => q.inId));
  const left = MAX_SUBS - side.subsUsed - queued.length;

  // Травмированные — первыми, затем по усталости (самые уставшие выше).
  const field = [...side.onField].sort((a, b) => Number(b.injured) - Number(a.injured) || a.stamina - b.stamina);
  const bench = [...side.bench].sort((a, b) => b.stamina - a.stamina);

  function pickOut(id: string) {
    if (outIds.has(id)) return;
    setError(null);
    setSelOut(selOut === id ? null : id);
  }
  function pickIn(id: string) {
    if (inIds.has(id)) return;
    if (!selOut) { setError('Сначала выберите игрока на поле, которого меняете.'); return; }
    if (left <= 0) { setError(`Лимит — ${MAX_SUBS} замен за матч.`); return; }
    setPlan([...plan, { outId: selOut, inId: id }]);
    setSelOut(null); setError(null);
  }
  async function submit() {
    if (!plan.length) return;
    setSending(true); setError(null);
    const res = await onConfirm(plan);
    setSending(false);
    if (!res.ok) { setError(res.error ?? 'Не удалось выполнить замены.'); return; }
    onClose();
  }

  const row = (p: SubPlayer, kind: 'out' | 'in') => {
    const taken = kind === 'out' ? outIds.has(p.id) : inIds.has(p.id);
    const selected = kind === 'out' && selOut === p.id;
    return (
      <button key={p.id} type="button" disabled={taken} onClick={() => (kind === 'out' ? pickOut(p.id) : pickIn(p.id))}
        className={`group w-full flex items-center gap-2.5 rounded-[var(--radius-sm)] border px-2.5 py-2 text-left text-sm transition-colors
          ${taken ? 'opacity-40 cursor-not-allowed border-[var(--border)]'
            : selected ? 'border-[var(--accent-border)]'
            : p.injured ? 'border-red-500/40 hover:bg-red-500/10' : 'border-[var(--border)] hover:bg-[var(--surface-hover)]'}`}
        style={selected ? { background: 'var(--accent-soft)' } : p.injured && !taken ? { background: 'rgba(239,68,68,0.08)' } : undefined}>
        <span className="eyebrow text-[10px] w-9 shrink-0">{p.pos}</span>
        <span className="flex-1 min-w-0">
          <span className="flex items-center gap-1.5">
            <span className="truncate font-medium">{p.name}</span>
            {p.injured && <BriefcaseMedical size={14} className="shrink-0 text-[var(--red)]" aria-label="Травма" />}
            {p.yellow > 0 && <span className="shrink-0 inline-block w-2 h-3 rounded-[2px] bg-[#f5c542]" title="Жёлтая карточка" />}
          </span>
          <span className="mt-1 block h-1 rounded-full bg-white/10 overflow-hidden">
            <span className="block h-full rounded-full" style={{ width: `${Math.max(4, p.stamina)}%`, background: fitColor(p.stamina) }} />
          </span>
        </span>
        <span className={`tabular text-[11px] text-right shrink-0 ${p.injured ? 'w-12' : 'w-7'}`} style={{ color: p.injured ? 'var(--red)' : fitColor(p.stamina) }}>
          {p.injured ? 'травма' : p.stamina}
        </span>
      </button>
    );
  };

  const pairLine = (q: Pair, removable: boolean, i: number) => {
    const o = byId.get(q.outId), n = byId.get(q.inId);
    return (
      <div key={`${q.outId}-${q.inId}`} className="flex items-center gap-2 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-1.5 text-sm">
        <span className="text-[var(--red)] font-medium truncate">{o?.name ?? '—'}</span>
        <ArrowRight size={14} className="text-[var(--text-muted)] shrink-0" />
        <span className="text-[var(--accent)] font-medium truncate flex-1">{n?.name ?? '—'}</span>
        <span className="eyebrow text-[10px]">{n?.pos}</span>
        {removable
          ? <button type="button" onClick={() => setPlan(plan.filter((_, j) => j !== i))} className="p-1 rounded hover:bg-[var(--surface-hover)] text-[var(--text-muted)]" aria-label="Убрать"><X size={14} /></button>
          : <Clock size={14} className="text-[var(--text-muted)]" aria-label="Ждёт ближайшей минуты" />}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="w-full max-w-2xl rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--surface)] p-5 max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-1">
          <h3 className="flex items-center gap-2"><ArrowLeftRight size={16} className="text-[var(--accent)]" /> Замены</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-[var(--surface-hover)] text-[var(--text-muted)]" aria-label="Закрыть"><X size={16} /></button>
        </div>
        <p className="text-xs text-[var(--text-muted)] mb-4">
          Выберите игрока на поле, затем запасного — пара добавится в план. Можно набрать несколько замен и выполнить их разом.
          {' '}Осталось замен: <b className="text-[var(--text-primary)]">{Math.max(0, left)}</b> из {MAX_SUBS}.
        </p>

        <div className="grid sm:grid-cols-2 gap-4 min-h-0 overflow-y-auto pr-1">
          <div>
            <div className="eyebrow mb-1.5">На поле — кого меняем</div>
            <div className="space-y-1.5">{field.map((p) => row(p, 'out'))}</div>
          </div>
          <div>
            <div className="eyebrow mb-1.5">Скамейка — кто выходит</div>
            <div className="space-y-1.5">
              {bench.length === 0 ? <p className="text-xs text-[var(--text-muted)]">Нет доступных игроков.</p> : bench.map((p) => row(p, 'in'))}
            </div>
          </div>
        </div>

        {(side.pending?.length > 0 || plan.length > 0) && (
          <div className="mt-4 pt-3 border-t border-[var(--border)] space-y-1.5">
            {side.pending?.length > 0 && <div className="eyebrow text-[10px]">Отправлены — выполнятся на ближайшей минуте</div>}
            {side.pending?.map((q, i) => pairLine(q, false, i))}
            {plan.length > 0 && <div className="eyebrow text-[10px] pt-1">План замен</div>}
            {plan.map((q, i) => pairLine(q, true, i))}
          </div>
        )}

        {error && <div className="mt-3 text-sm text-[var(--red)]">{error}</div>}

        <div className="flex gap-2 mt-4">
          <button type="button" onClick={onClose} className="btn btn-secondary flex-1 justify-center">Отмена</button>
          <button type="button" onClick={submit} disabled={!plan.length || sending} className="btn btn-primary flex-1 justify-center">
            {sending ? <><Loader size={15} className="animate-spin" /> Выполняю…</> : plan.length ? `Выполнить замены (${plan.length})` : 'Выберите замену'}
          </button>
        </div>
      </div>
    </div>
  );
}
