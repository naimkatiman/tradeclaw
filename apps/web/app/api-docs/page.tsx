'use client';

import { useState, useEffect } from 'react';
import { PageNavBar } from '../../components/PageNavBar';

interface Parameter {
  name: string;
  in: string;
  schema?: { type: string; enum?: string[]; minimum?: number; maximum?: number };
  description?: string;
  required?: boolean;
}

interface Endpoint {
  method: string;
  path: string;
  summary: string;
  description: string;
  parameters?: Parameter[];
  responses: Record<string, { description: string; content?: Record<string, unknown> }>;
}

interface OpenAPISpec {
  openapi: string;
  info: { title: string; version: string; description: string };
  servers: { url: string; description: string }[];
  paths: Record<string, Record<string, {
    summary: string;
    description: string;
    parameters?: Parameter[];
    responses: Record<string, { description: string; content?: Record<string, unknown> }>;
  }>>;
}

export default function ApiDocsPage() {
  const [spec, setSpec] = useState<OpenAPISpec | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [baseUrl, setBaseUrl] = useState(() => typeof window !== 'undefined' ? window.location.origin : '');

  useEffect(() => {
    fetch('/api/docs')
      .then(r => r.json())
      .then(setSpec)
      .catch(() => setSpec(null));
  }, []);

  const endpoints: Endpoint[] = spec
    ? Object.entries(spec.paths).flatMap(([path, methods]) =>
        Object.entries(methods).map(([method, details]) => ({
          method: method.toUpperCase(),
          path,
          ...details,
        }))
      )
    : [];

  const methodColors: Record<string, string> = {
    GET: 'bg-emerald-700',
    POST: 'bg-blue-600',
    PUT: 'bg-zinc-600',
    DELETE: 'bg-rose-600',
  };

  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
      <PageNavBar />
      <main className="max-w-4xl mx-auto px-4 py-12">
        <h1 className="text-3xl font-semibold mb-2">API Documentation</h1>
        {spec && (
          <p className="text-[var(--text-secondary)] mb-8">
            {spec.info.description} — v{spec.info.version}
          </p>
        )}

        {/* Server selector */}
        {spec && (
          <div className="mb-8 p-4 bg-[var(--bg-card)] rounded-lg border border-[var(--border)]">
            <label className="block text-sm text-[var(--text-secondary)] mb-2">Base URL</label>
            <select
              value={baseUrl}
              onChange={e => setBaseUrl(e.target.value)}
              className="w-full bg-[var(--surface-raised)] border border-[var(--border)] rounded px-3 py-2 text-sm"
            >
              {spec.servers.map(s => (
                <option key={s.url} value={s.url}>
                  {s.url} ({s.description})
                </option>
              ))}
              <option value={typeof window !== 'undefined' ? window.location.origin : ''}>
                Current origin
              </option>
            </select>
          </div>
        )}

        {/* Endpoints */}
        <div className="space-y-4">
          {endpoints.map(ep => {
            const key = `${ep.method}-${ep.path}`;
            const isOpen = expanded === key;
            return (
              <div
                key={key}
                className="border border-[var(--border)] rounded-lg overflow-hidden bg-[var(--bg-card)]"
              >
                <button
                  onClick={() => setExpanded(isOpen ? null : key)}
                  className="w-full flex flex-wrap items-center gap-x-4 gap-y-1 text-start px-4 py-3 hover:bg-[var(--surface-raised)] transition"
                >
                  <span
                    className={`px-2 py-1 text-xs font-semibold text-white rounded ${methodColors[ep.method] || 'bg-zinc-600'}`}
                  >
                    {ep.method}
                  </span>
                  <code className="text-sm text-[var(--text-secondary)] flex-1 text-left [overflow-wrap:anywhere]">{ep.path}</code>
                  <span className="text-[var(--text-secondary)] text-sm max-sm:w-full">{ep.summary}</span>
                  <span className="text-[var(--text-secondary)]">{isOpen ? '▲' : '▼'}</span>
                </button>

                {isOpen && (
                  <div className="px-4 py-4 border-t border-[var(--border)] space-y-4">
                    <p className="text-sm text-[var(--text-secondary)]">{ep.description}</p>

                    {ep.parameters && ep.parameters.length > 0 && (
                      <div>
                        <h4 className="text-xs font-semibold text-[var(--text-secondary)] mb-2">
                          Parameters
                        </h4>
                        <div className="space-y-2">
                          {ep.parameters.map(p => (
                            <div
                              key={p.name}
                              className="flex flex-wrap items-start gap-3 text-sm bg-[var(--surface-raised)] rounded px-3 py-2"
                            >
                              <code className="text-[var(--color-up)]">{p.name}</code>
                              <span className="text-[var(--text-secondary)]">({p.in})</span>
                              {p.required && (
                                <span className="text-[var(--color-down)] text-xs">required</span>
                              )}
                              <span className="text-[var(--text-secondary)] flex-1">{p.description}</span>
                              {p.schema?.enum && (
                                <span className="text-xs text-[var(--text-secondary)]">
                                  [{p.schema.enum.join(', ')}]
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* cURL example */}
                    <div>
                      <h4 className="text-xs font-semibold text-[var(--text-secondary)] mb-2">
                        Example
                      </h4>
                      <pre className="bg-[var(--background)] rounded p-3 text-xs overflow-x-auto">
                        <code className="text-[var(--text-secondary)]">
                          curl -X {ep.method} &quot;{baseUrl}{ep.path}&quot;
                        </code>
                      </pre>
                    </div>

                    {/* Responses */}
                    <div>
                      <h4 className="text-xs font-semibold text-[var(--text-secondary)] mb-2">
                        Responses
                      </h4>
                      <div className="space-y-1">
                        {Object.entries(ep.responses).map(([code, resp]) => (
                          <div key={code} className="flex gap-3 text-sm">
                            <span
                              className={`font-mono ${code.startsWith('2') ? 'text-[var(--color-up)]' : 'text-[var(--color-down)]'}`}
                            >
                              {code}
                            </span>
                            <span className="text-[var(--text-secondary)]">{resp.description}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {!spec && (
          <div className="text-center py-12 text-[var(--text-secondary)]">Loading API specification...</div>
        )}
      </main>
    </div>
  );
}
