export default function StrategiesLoading() {
  return (
    <div className="min-h-screen bg-[var(--background)] flex items-center justify-center">
      <div className="flex items-center gap-3 text-[var(--text-secondary)]">
        <span role="status" className="text-base">Loading strategies…</span>
      </div>
    </div>
  );
}
