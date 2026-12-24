/** Route-level loading state: words, no invented shapes or figures. */
export default function Loading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--background)]" role="status" aria-busy="true">
      <p className="text-base text-[var(--text-secondary)]">Loading…</p>
    </div>
  );
}
