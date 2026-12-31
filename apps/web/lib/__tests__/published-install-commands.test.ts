/**
 * Install lines that readers (and AI assistants) copy must name packages that
 * exist and are ours. An unpublished name is worse than a broken link: anyone
 * can register it and run code on the reader's computer.
 *
 * Published on npm by the maintainer as of 2026-12-31: tradeclaw, create-tradeclaw,
 * tradeclaw-demo. PyPI's "tradeclaw" belongs to another project. Publish a
 * package first, then add its name here.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(__dirname, '..', '..', '..', '..');
const PUBLISHED = new Set(['tradeclaw', 'create-tradeclaw', 'tradeclaw-demo']);
const SCAN = ['README.md', 'README.ja.md', 'README.ko.md', 'README.zh.md', 'packages', 'apps/web/app', 'apps/web/components', 'apps/web/content', 'apps/web/lib', 'docs/operators'];
// Unpublished blog drafts (never listed, see app/blog/posts.ts) are left out.
const SKIP = /node_modules|\/dist\/|\/\.next\/|__tests__|\/draft-[^/]+\.mdx$/;
const EXT = /\.(md|mdx|tsx?|mjs|js|txt|json)$/;

function files(path: string): string[] {
  const full = join(ROOT, path);
  const st = statSync(full, { throwIfNoEntry: false });
  if (!st) return [];
  if (st.isFile()) return EXT.test(full) ? [full] : [];
  return readdirSync(full).flatMap((n) => (SKIP.test(`${full}/${n}`) ? [] : files(join(path, n))));
}

const RE_NPM = /\b(?:npx(?:\s+-y)?|npm\s+(?:i|install)(?:\s+-g)?|npm\s+(?:create|init))\s+((?:@naimkatiman\/)?(?:create-)?tradeclaw[\w-]*)/g;
const RE_PIP = /\bpip3?\s+install\s+tradeclaw\b/g;

describe('published install commands', () => {
  const all = SCAN.flatMap(files).filter((f) => !f.endsWith('package.json') && !f.endsWith('package-lock.json'));

  it('scans the README, the packages and the site', () => {
    expect(all.length).toBeGreaterThan(50);
  });

  it('name only packages that are published and ours', () => {
    const bad: string[] = [];
    for (const f of all) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(RE_NPM)) {
        let name = m[1];
        if (/npm\s+(?:create|init)/.test(m[0]) && !name.startsWith('create-')) name = `create-${name}`;
        if (!PUBLISHED.has(name)) bad.push(`${relative(ROOT, f)}: ${m[0]}`);
      }
      for (const m of text.matchAll(RE_PIP)) bad.push(`${relative(ROOT, f)}: ${m[0]} (PyPI's tradeclaw is another project)`);
    }
    expect(bad).toEqual([]);
  });
});
