export default function Loading() {
  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <div className="flex flex-col items-center gap-3 text-[var(--muted)]">
        <div className="w-8 h-8 rounded-full border-2 border-[var(--line-strong)] border-t-[var(--accent)] animate-spin" />
        <span className="text-sm">Загрузка…</span>
      </div>
    </div>
  );
}
