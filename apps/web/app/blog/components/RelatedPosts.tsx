import Link from 'next/link';
import { getOtherPosts, formatPostDate } from '../posts';

interface RelatedPostsProps {
  currentSlug: string;
}

export function RelatedPosts({ currentSlug }: RelatedPostsProps) {
  const related = getOtherPosts(currentSlug);

  if (related.length === 0) return null;

  return (
    <section aria-labelledby="related-heading" className="mt-12 border-t border-[var(--border)] pt-8">
      <h2 id="related-heading" className="text-xs text-[var(--text-secondary)] mb-4 font-semibold">
        Keep reading
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        {related.map((post) => (
          <Link
            key={post.slug}
            href={`/blog/${post.slug}`}
            className="block rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-4 transition-colors hover:border-[var(--border)]"
          >
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              {post.tags.slice(0, 2).map((tag) => (
                <span
                  key={tag}
                  className="text-xs px-1.5 py-0.5 rounded bg-emerald-500/10 text-[var(--color-up)] border border-emerald-500/20"
                >
                  {tag}
                </span>
              ))}
            </div>
            <h3 className="text-sm font-semibold text-[var(--foreground)] mb-1 leading-snug">{post.title}</h3>
            <p className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed">{post.excerpt}</p>
            <p className="mt-2 text-xs text-[var(--text-secondary)]">
              {formatPostDate(post.date)} · {post.readTime} read
            </p>
          </Link>
        ))}
      </div>
    </section>
  );
}
