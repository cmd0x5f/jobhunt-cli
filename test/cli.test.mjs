import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { helpText, USAGE } from '../src/cli.mjs';
import { which } from '../src/which.mjs';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
const dir = mkdtempSync(join(tmpdir(), 'jobhunt-cli-'));
after(() => rmSync(dir, { recursive: true, force: true }));

test('help lists every command and one command on request', () => {
  const all = helpText();
  for (const name of Object.keys(USAGE)) assert.match(all, new RegExp(`jobhunt ${name}\\b`));
  assert.match(helpText('track'), /--list/);
  assert.doesNotMatch(helpText('track'), /jobhunt dashboard/);
});

test('the CLI prints help, version and a useful unknown-command error', () => {
  assert.match(run().stdout, /Commands:/);
  assert.match(run('--help').stdout, /jobhunt scrape/);
  assert.match(run('help', 'render').stdout, /documents\.json/);
  assert.match(run('render', '--help').stdout, /documents\.json/);
  assert.match(run('--version').stdout.trim(), /^\d+\.\d+\.\d+$/);
  const bad = run('hunt');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Unknown command "hunt"[\s\S]*Commands:/);
  assert.equal(run('help', 'nope').status, 1);
});

test('which finds programs on PATH, with Windows extensions', () => {
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'soffice.EXE'), '');
  writeFileSync(join(bin, 'qlmanage'), '');
  assert.equal(which('soffice', { env: { PATH: bin, PATHEXT: '.COM;.EXE' }, platform: 'win32' }), join(bin, 'soffice.EXE'));
  if (process.platform !== 'win32') {
    assert.equal(which('qlmanage', { env: { PATH: `/nope:${bin}` }, platform: 'linux' }), join(bin, 'qlmanage'));
    assert.equal(which('libreoffice', { env: { PATH: bin }, platform: 'linux' }), null);
  }
  assert.ok(which('node'), 'node itself should be on PATH');
});
