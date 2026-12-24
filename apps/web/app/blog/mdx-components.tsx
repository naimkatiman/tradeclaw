import Link from 'next/link';
import type { ComponentPropsWithoutRef } from 'react';
import { EmailCapture } from './components/EmailCapture';
import { RelatedPosts } from './components/RelatedPosts';

/**
 * TradeClaw is fully free — the trial CTA component was deleted with the
 * tier system. Legacy MDX posts still contain <TrialCTA …/> tags; this
 * null stub keeps them rendering until a content pass strips the tags.
 */
function TrialCTA() {
  return null;
}

type AnchorProps = ComponentPropsWithoutRef<'a'>;

function MdxAnchor({ href, children, ...rest }: AnchorProps) {
  if (!href) return <a {...rest}>{children}</a>;
  if (href.startsWith('/')) {
    return (
      <Link href={href} className="text-[var(--color-up)] hover:underline">
        {children}
      </Link>
    );
  }
  if (href.startsWith('#')) {
    return (
      <a href={href} className="text-[var(--color-up)] hover:underline" {...rest}>
        {children}
      </a>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-[var(--color-up)] hover:underline"
      {...rest}
    >
      {children}
    </a>
  );
}

export const mdxComponents = {
  a: MdxAnchor,
  h2: (props: ComponentPropsWithoutRef<'h2'>) => (
    <h2 className="text-lg font-semibold text-[var(--foreground)] mt-8 mb-3" {...props} />
  ),
  h3: (props: ComponentPropsWithoutRef<'h3'>) => (
    <h3 className="font-semibold text-[var(--foreground)] mt-6 mb-2" {...props} />
  ),
  p: (props: ComponentPropsWithoutRef<'p'>) => (
    <p className="text-[var(--text-secondary)] leading-7" {...props} />
  ),
  ul: (props: ComponentPropsWithoutRef<'ul'>) => (
    <ul className="space-y-2 text-[var(--text-secondary)] list-disc list-inside" {...props} />
  ),
  ol: (props: ComponentPropsWithoutRef<'ol'>) => (
    <ol className="space-y-2 text-[var(--text-secondary)] list-decimal list-inside" {...props} />
  ),
  strong: (props: ComponentPropsWithoutRef<'strong'>) => (
    <strong className="text-[var(--foreground)]" {...props} />
  ),
  code: (props: ComponentPropsWithoutRef<'code'>) => (
    <code
      className="text-[var(--color-up)] bg-[var(--surface-raised)] px-1.5 py-0.5 rounded text-xs"
      {...props}
    />
  ),
  pre: (props: ComponentPropsWithoutRef<'pre'>) => (
    <pre
      className="bg-[var(--bg-card)] border border-[var(--border)] rounded-xl p-4 text-xs text-[var(--text-secondary)] overflow-x-auto leading-relaxed font-mono"
      {...props}
    />
  ),
  hr: () => <hr className="border-[var(--border)] my-8" />,
  blockquote: (props: ComponentPropsWithoutRef<'blockquote'>) => (
    <blockquote
      className="border-l-2 border-emerald-500/40 pl-4 text-[var(--text-secondary)] italic"
      {...props}
    />
  ),
  EmailCapture,
  RelatedPosts,
  TrialCTA,
};
