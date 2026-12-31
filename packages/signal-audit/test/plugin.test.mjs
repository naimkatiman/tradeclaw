import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const plugin = join(root, 'plugins', 'signal-audit');

test("the plugin's copy of the audit matches the source", () => {
  // Fails with the command to run when packages/signal-audit changed and the plugin didn't.
  execFileSync(process.execPath, [join(root, 'scripts', 'build-signal-audit-plugin.mjs'), '--check'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
});

test('the plugin runs alone, copied into an empty folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tc-plugin-run-'));
  cpSync(plugin, join(dir, 'signal-audit'), { recursive: true });
  mkdirSync(join(dir, 'work'));
  const out = execFileSync(process.execPath, [join(dir, 'signal-audit', 'skills', 'check-signal-channel', 'scripts', 'bin', 'audit.mjs'), '--demo', '--brief'], { cwd: join(dir, 'work'), encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  const b = JSON.parse(out);
  assert.equal(b.ok, true);
  assert.equal(b.synthetic, true);
});

test('the manifests agree with the package and the skill', () => {
  const version = JSON.parse(readFileSync(join(root, 'packages', 'signal-audit', 'package.json'), 'utf8')).version;
  for (const m of ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json']) {
    const j = JSON.parse(readFileSync(join(plugin, m), 'utf8'));
    assert.equal(j.name, 'signal-audit', m);
    assert.equal(j.version, version, m);
  }
  const skill = readFileSync(join(plugin, 'skills', 'check-signal-channel', 'SKILL.md'), 'utf8');
  assert.match(skill, /^---\nname: check-signal-channel\ndescription: .*Use when .*Not for /s);
  const market = JSON.parse(readFileSync(join(root, '.claude-plugin', 'marketplace.json'), 'utf8'));
  assert.deepEqual(market.plugins.map((p) => [p.name, p.source]), [['signal-audit', './plugins/signal-audit']]);
});
