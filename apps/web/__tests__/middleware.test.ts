import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";

let config: (typeof import("../middleware"))["config"];
let middleware: (typeof import("../middleware"))["middleware"];

beforeAll(() => {
  // Importing middleware starts its periodic rate-limit cleanup timer.
  // Own that timer in this test so the Jest process can exit after the suite.
  jest.useFakeTimers();
  ({ config, middleware } = jest.requireActual<typeof import("../middleware")>("../middleware"));
});

afterAll(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

/**
 * Characterization test for the global middleware matcher.
 *
 * This asserts the CURRENT matcher coverage of apps/web/middleware.ts so that a
 * future (owner/Fatin-approved) middleware.ts -> proxy.ts convention migration
 * cannot silently change which requests receive auth / rate-limiting / security
 * headers. See docs/ai-improvement/middleware-proxy-migration-note.md.
 *
 * This file is test-only: it imports the existing `export const config` and
 * makes assertions. It does NOT change any runtime, auth, rate-limit, header, or
 * matcher behavior.
 *
 * NOTE: the doc references `unstable_doesProxyMatch`; the installed Next version
 * exposes `unstable_doesMiddlewareMatch`, which is what is used here.
 */
describe("middleware matcher characterization", () => {
  const matches = (url: string) =>
    unstable_doesMiddlewareMatch({ config, url });

  describe("included paths (middleware MUST run)", () => {
    const included = [
      "/api/health",
      "/api/admin",
      "/api/admin/signals",
      "/api/webhooks/deliver",
      "/dashboard",
      "/embed",
      "/embed/signal-card",
      "/",
    ];
    it.each(included)("matches %s", (url) => {
      expect(matches(url)).toBe(true);
    });
  });

  describe("excluded static assets (middleware MUST NOT run)", () => {
    const excluded = [
      "/_next/static/chunks/main.js",
      "/_next/image",
      "/_next/webpack-hmr",
      "/favicon.ico",
      "/sw.js",
      "/manifest.json",
    ];
    it.each(excluded)("does not match %s", (url) => {
      expect(matches(url)).toBe(false);
    });
  });
});

describe("request limit buckets", () => {
  const ask = async (path: string, ip: string) =>
    (await middleware(new NextRequest(`https://example.test${path}`, { headers: { "x-forwarded-for": ip } }))).status;

  it("lets one 500-call audit through and leaves the visitor's other requests alone", async () => {
    const audit = new Set<number>();
    for (let i = 0; i < 500; i++) audit.add(await ask("/api/audit/candles?symbol=XAUUSD", "10.0.0.1"));
    expect([...audit]).toEqual([200]);
    expect(await ask("/api/prices", "10.0.0.1")).toBe(200);
  });

  it("still limits the audit route and every other route", async () => {
    for (let i = 0; i < 600; i++) await ask("/api/audit/candles", "10.0.0.2");
    expect(await ask("/api/audit/candles", "10.0.0.2")).toBe(429);
    for (let i = 0; i < 60; i++) expect(await ask("/api/prices", "10.0.0.3")).toBe(200);
    expect(await ask("/api/prices", "10.0.0.3")).toBe(429);
    expect(await ask("/api/audit/candles/other", "10.0.0.3")).toBe(429);
  });
});
