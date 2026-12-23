import Link from "next/link";
import type { Locale } from "../../lib/translations";
import { SUPPORTED_LOCALES } from "../../lib/translations";

interface LocaleSwitcherProps {
  current: Locale;
}

export function LocaleSwitcher({ current }: LocaleSwitcherProps) {
  return (
    <div className="inline-flex max-w-full items-center rounded border border-[var(--border-strong)] text-sm">
      {SUPPORTED_LOCALES.map((loc) => (
        <Link
          key={loc.code}
          href={loc.href}
          aria-current={loc.code === current ? "page" : undefined}
          className={`inline-flex min-h-11 min-w-11 items-center justify-center px-3 font-medium transition-colors duration-150 ${
            loc.code === current
              ? "bg-[var(--surface-raised)] text-[var(--foreground)] shadow-[inset_0_-2px_0_var(--brand)]"
              : "text-[var(--text-secondary)] hover:text-[var(--foreground)]"
          }`}
        >
          {loc.label}
        </Link>
      ))}
    </div>
  );
}
