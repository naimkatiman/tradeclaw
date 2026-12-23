'use client';

import { useCallback, useEffect, useState } from 'react';

interface Post {
  id: string;
  kind: string;
  signalId: string | null;
  imageUrl: string | null;
  copy: string;
  status: string;
  postUrl: string | null;
  createdAt: string;
}

const STATUS_COLORS: Record<string, string> = {
  pending: 'bg-[var(--bg-card)] text-[var(--text-secondary)]',
  approved: 'bg-emerald-900/40 text-[var(--color-up)]',
  posted: 'bg-blue-900/40 text-[var(--foreground)]',
  rejected: 'bg-rose-900/40 text-[var(--color-down)]',
};

export default function SocialQueuePage() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [filter, setFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);

  const fetchPosts = useCallback(async () => {
    const url = filter
      ? `/api/admin/social-queue?status=${filter}`
      : '/api/admin/social-queue';
    const res = await fetch(url);
    if (res.status === 401) {
      // eslint-disable-next-line react-hooks/immutability
      window.location.href = '/admin/login?redirect=/admin/social-queue';
      return;
    }
    if (res.ok) {
      const data = await res.json();
      setPosts(data.posts);
    }
    setLoading(false);
  }, [filter]);

  useEffect(() => { fetchPosts(); }, [fetchPosts]);

  const doAction = async (action: string, id: string) => {
    const res = await fetch('/api/admin/social-queue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, id }),
    });
    if (res.status === 401) {
      // eslint-disable-next-line react-hooks/immutability
      window.location.href = '/admin/login?redirect=/admin/social-queue';
      return;
    }
    fetchPosts();
  };

  return (
    <main className="mx-auto max-w-6xl p-6">
      <h1 className="mb-6 text-2xl font-semibold">Social Post Queue</h1>

      {/* Filter */}
      <div className="mb-6 flex flex-wrap gap-2">
        {['', 'pending', 'approved', 'posted', 'rejected'].map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={`rounded px-3 py-1 text-sm ${filter === s ? 'bg-[var(--foreground)] text-[var(--background)]' : 'bg-[var(--surface-raised)] text-[var(--text-secondary)] hover:bg-[var(--surface-raised)]'}`}
          >
            {s || 'All Actionable'}
          </button>
        ))}
      </div>

      {loading && <p className="text-[var(--text-secondary)]">Loading...</p>}

      <div className="space-y-4">
        {posts.map((post) => (
          <div key={post.id} className="rounded-lg border border-[var(--border)] bg-[var(--bg-card)] p-4">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATUS_COLORS[post.status] ?? ''}`}>
                  {post.status}
                </span>
                <span className="text-xs text-[var(--text-secondary)]">{post.kind}</span>
                <span className="text-xs text-[var(--text-secondary)]">{new Date(post.createdAt).toLocaleString()}</span>
              </div>
              <div className="flex gap-2">
                {post.status === 'pending' && (
                  <>
                    <button
                      onClick={() => doAction('approve', post.id)}
                      className="rounded bg-[var(--foreground)] px-3 py-1 text-xs font-medium text-[var(--background)] hover:opacity-90"
                    >
                      Approve
                    </button>
                    <button
                      onClick={() => doAction('reject', post.id)}
                      className="rounded bg-rose-800 px-3 py-1 text-xs font-medium text-white hover:bg-rose-700"
                    >
                      Reject
                    </button>
                  </>
                )}
                {post.postUrl && (
                  <a href={post.postUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-[var(--foreground)] underline">
                    View Post
                  </a>
                )}
              </div>
            </div>
            <pre className="whitespace-pre-wrap rounded bg-[var(--surface-inset)] p-3 text-sm text-[var(--text-secondary)]">{post.copy}</pre>
            {post.imageUrl && (
              <div className="mt-2">
                <a href={post.imageUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-[var(--text-secondary)] underline">
                  Preview OG Image
                </a>
              </div>
            )}
          </div>
        ))}
        {!loading && posts.length === 0 && (
          <p className="text-center text-[var(--text-secondary)]">No posts in queue</p>
        )}
      </div>
    </main>
  );
}
