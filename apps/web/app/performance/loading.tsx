export default function PerformanceLoading() {
  return (
    <div className="min-h-screen bg-[var(--background)] flex items-center justify-center">
      <div className="flex items-center gap-3 text-[var(--text-secondary)]">
        <span role="status" className="text-base">Loading metrics…</span>
      </div>
    </div>
  );
}
