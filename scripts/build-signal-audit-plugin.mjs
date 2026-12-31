#!/usr/bin/env node
// Copies the signal audit into plugins/signal-audit, from the real source, so the
// check-signal-channel skill stands alone once installed: the command line, every
// module it imports and a package.json, nothing else. `--check` builds into a
// temporary folder and fails when the committed copy differs, so CI catches a
// plugin left behind by a change to the audit.
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, statSync, mkdtempSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(root, 'packages', 'signal-audit');
const plugin = join(root, 'plugins', 'signal-audit');
const target = join(plugin, 'skills', 'check-signal-channel', 'scripts');
const ENTRY = 'bin/audit.mjs';
const MAX = 256 * 1024;

/** Every local module reachable from the command line by a static or dynamic import. */
function closure() {
  const seen = new Set();
  const queue = [ENTRY];
  while (queue.length) {
    const rel = queue.shift();
    if (seen.has(rel)) continue;
    seen.add(rel);
    const text = readFileSync(join(source, rel), 'utf8');
    // An import whose path is built at run time can't be followed, so it fails the build.
    for (const m of text.matchAll(/\bimport\(([^)]*)\)/g)) {
      const arg = m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim();
      if (!/^['"](?:\.{1,2}\/|node:)[^'"$]+['"]$/.test(arg)) throw new Error(`${rel} has an import the build can't follow: ${m[0]}. Use a fixed relative path.`);
    }
    for (const m of text.matchAll(/(?:from|import)\s*\(?\s*(?:\/\*[^*]*\*\/\s*)*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const dep = relative(source, resolve(dirname(join(source, rel)), m[1]));
      if (!existsSync(join(source, dep))) throw new Error(`${rel} imports ${m[1]}, which does not exist.`);
      queue.push(dep);
    }
  }
  return [...seen].sort();
}

function packageJson() {
  const { name, version, description, type, license, engines } = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
  return `${JSON.stringify({ name, version, description, type, license, engines, private: true }, null, 2)}\n`;
}

function build(out) {
  rmSync(out, { recursive: true, force: true });
  for (const rel of closure()) {
    const bytes = readFileSync(join(source, rel));
    if (bytes.length > MAX) throw new Error(`${rel} is over 256 KB, the most a plugin script may be.`);
    mkdirSync(dirname(join(out, rel)), { recursive: true });
    writeFileSync(join(out, rel), bytes);
  }
  writeFileSync(join(out, 'package.json'), packageJson());
}

function files(dir, base = dir) {
  return readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n), base) : [relative(base, join(dir, n))])).sort();
}

const version = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8')).version;
for (const manifest of ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json']) {
  const v = JSON.parse(readFileSync(join(plugin, manifest), 'utf8')).version;
  if (v !== version) {
    console.error(`plugins/signal-audit/${manifest} says ${v}, packages/signal-audit/package.json says ${version}.`);
    process.exit(1);
  }
}

if (process.argv.includes('--check')) {
  const tmp = mkdtempSync(join(tmpdir(), 'tc-plugin-'));
  build(tmp);
  const want = files(tmp);
  const have = existsSync(target) ? files(target) : [];
  const differ = [...new Set([...want, ...have])].filter((f) => !want.includes(f) || !have.includes(f) || !readFileSync(join(tmp, f)).equals(readFileSync(join(target, f))));
  rmSync(tmp, { recursive: true, force: true });
  if (differ.length) {
    console.error(`The plugin's copy of the signal audit is out of date (${differ.slice(0, 5).join(', ')}${differ.length > 5 ? ', ...' : ''}). Run: node scripts/build-signal-audit-plugin.mjs`);
    process.exit(1);
  }
  console.log(`Plugin copy is current (${want.length} files).`);
} else {
  build(target);
  console.log(`Built ${relative(root, target)} (${files(target).length} files, version ${version}).`);
}
