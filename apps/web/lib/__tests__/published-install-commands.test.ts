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
const SCAN = ['README.md', 'README.ja.md', 'README.ko.md', 'README.zh.md', 'CONTRIBUTING.md', 'AGENTS.md', 'packages', 'apps/web/app', 'apps/web/components', 'apps/web/content', 'apps/web/lib', 'apps/web/public', 'docs/operators', 'examples', 'plugins', '.claude-plugin'];
// Unpublished blog drafts (never listed, see app/blog/posts.ts) are left out.
const SKIP = /node_modules|[\\/]dist[\\/]|[\\/]\.next[\\/]|__tests__|[\\/]draft-[^\\/]+\.mdx$/;
const EXT = /\.(md|mdx|tsx?|mjs|js|txt|json|svg|html)$/;

function files(path: string): string[] {
  const full = join(ROOT, path);
  const st = statSync(full, { throwIfNoEntry: false });
  if (!st) return [];
  if (st.isFile()) return EXT.test(full) ? [full] : [];
  return readdirSync(full).flatMap((n) => (SKIP.test(`${full}/${n}`) ? [] : files(join(path, n))));
}

// No leading \b: inside a template string a command follows a literal "\n", as in "\nnpx tradeclaw".
const FLAGS = String.raw`(?:\s+-{1,2}[\w-]+(?:=\S+)?)*`;
const RUNNERS = String.raw`npx|bunx|npm\s+(?:i|install|add|exec|create|init)|pnpm\s+(?:add|dlx|create)|yarn\s+(?:add|dlx|create)|bun\s+add`;
const NAME = String.raw`((?:@naimkatiman\/)?(?:create-)?tradeclaw[\w-]*)`;
const RE_NPM = new RegExp(String.raw`(?:(?<![A-Za-z0-9])|(?<=\\n))(?:${RUNNERS})${FLAGS}\s+${NAME}(?![\w-])`, 'g');
// MCP client configs: "args": ["-y", "tradeclaw-mcp"]
const RE_ARGS = new RegExp(String.raw`"args"\s*:\s*\[[^\]]*?"${NAME}"`, 'g');
const RE_PIP = /(?:(?<![A-Za-z0-9])|(?<=\\n))(?:pip3?\s+install|pipx\s+install|uv\s+(?:add|pip\s+install))(?:\s+-{1,2}[\w-]+)*\s+tradeclaw(?![\w-])/g;

describe('the install-line patterns', () => {
  const hits = (t: string) => [...t.matchAll(RE_NPM), ...t.matchAll(RE_ARGS)].map((m) => m[1]);
  it('catch the forms people copy', () => {
    expect(hits('\\nnpx tradeclaw-mcp')).toEqual(['tradeclaw-mcp']);
    expect(hits('npm i -D tradeclaw-js')).toEqual(['tradeclaw-js']);
    expect(hits('npx --yes @naimkatiman/tradeclaw-mcp')).toEqual(['@naimkatiman/tradeclaw-mcp']);
    expect(hits('pnpm dlx tradeclaw-cli; yarn add tradeclaw-js; bunx tradeclaw-x')).toEqual(['tradeclaw-cli', 'tradeclaw-js', 'tradeclaw-x']);
    expect(hits('{ "command": "npx", "args": ["-y", "tradeclaw-mcp"] }')).toEqual(['tradeclaw-mcp']);
    expect('pip install -U tradeclaw'.match(RE_PIP)).not.toBeNull();
    expect('pip install tradeclaw-sdk'.match(RE_PIP)).toBeNull();
    expect(hits('npx tradeclaw signals --pair BTCUSD')).toEqual(['tradeclaw']);
  });
});

describe('published install commands', () => {
  const all = SCAN.flatMap(files).filter((f) => !f.endsWith('package.json') && !f.endsWith('package-lock.json'));

  it('scans the README, the packages and the site', () => {
    expect(all.length).toBeGreaterThan(50);
  });

  it('name only packages that are published and ours', () => {
    const bad: string[] = [];
    for (const f of all) {
      const text = readFileSync(f, 'utf8');
      for (const m of [...text.matchAll(RE_NPM), ...text.matchAll(RE_ARGS)]) {
        let name = m[1];
        if (/(?:npm|pnpm|yarn)\s+(?:create|init)/.test(m[0]) && !name.startsWith('create-')) name = `create-${name}`;
        if (!PUBLISHED.has(name)) bad.push(`${relative(ROOT, f)}: ${m[0]}`);
      }
      for (const m of text.matchAll(RE_PIP)) bad.push(`${relative(ROOT, f)}: ${m[0]} (PyPI's tradeclaw is another project)`);
    }
    expect(bad).toEqual([]);
  });
});
