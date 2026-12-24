'use client';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // Log error for debugging; Next.js requires the error param
  console.error(error);
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#0a0d0f',
          color: '#eef2f3',
          fontFamily: 'system-ui, -apple-system, sans-serif',
        }}
      >
        <div style={{ maxWidth: 480, padding: '0 24px' }}>
          <div
            style={{
              fontSize: 16,
              fontWeight: 600,
              color: '#34d399',
              marginBottom: 16,
            }}
          >
            TradeClaw
          </div>
          <h1 style={{ fontSize: 36, lineHeight: 1.1, fontWeight: 600, letterSpacing: '-0.02em', margin: '0 0 12px' }}>
            Something went wrong
          </h1>
          <p style={{ fontSize: 16, lineHeight: 1.5, color: '#98a5aa', margin: '0 0 28px' }}>
            An unexpected error occurred. Please try again.
          </p>
          <button
            onClick={reset}
            style={{
              minHeight: 44,
              padding: '8px 18px',
              background: '#eef2f3',
              color: '#0a0d0f',
              border: 'none',
              borderRadius: 4,
              fontSize: 15,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
