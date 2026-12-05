import assert from 'node:assert/strict';
import { test } from 'node:test';
import { envelopeData, parseJson } from '../src/browser.mjs';
import { validate } from '../src/config.mjs';
import { ageDays, localDate } from '../src/dates.mjs';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dedupe, filter, markSeen, sameLocation, updateSeen } from '../src/scrape.mjs';

test('ageDays reads relative and ISO dates in the configured time zone', () => {
  const now = new Date('2026-11-21T02:00:00Z'); // 10:00 in Manila, still Nov 20 in New York
  assert.equal(ageDays('52m ago', 'Asia/Manila', now), 0);
  assert.equal(ageDays('Just posted', 'Asia/Manila', now), 0);
  assert.equal(ageDays('2d ago', 'Asia/Manila', now), 2);
  assert.equal(ageDays('3 days ago', 'Asia/Manila', now), 3);
  assert.equal(ageDays('1 week ago', 'Asia/Manila', now), 7);
  assert.equal(ageDays('30+ days ago', 'Asia/Manila', now), 30);
  assert.equal(ageDays('2026-11-19', 'Asia/Manila', now), 2);
  assert.equal(ageDays('2026-11-19', 'America/New_York', now), 1);
  assert.equal(ageDays('', 'Asia/Manila', now), null);
  assert.equal(localDate('Asia/Manila', now), '2026-11-21');
});

test('validate reports problems a new user can act on', () => {
  const ok = { timezone: 'Asia/Manila', max_age_days: 3, sources: { jobstreet: { enabled: true, keywords: ['react'] } }, scoring: { weights: { a: 60, b: 40 } } };
  assert.deepEqual(validate(ok), []);
  const bad = validate({ timezone: 'Mars/Base', max_age_days: 0, sources: { jobstreet: { enabled: true, keywords: [] } }, search: { exclude_title: ['('] }, scoring: { weights: { a: 50 } } });
  assert.equal(bad.length, 5, bad.join('\n'));
  assert.match(validate({ timezone: 'UTC', max_age_days: 3, sources: {} })[0], /enable at least one board/);
  assert.match(validate({ ...ok, seen_days: 2 }).join(), /seen_days \(2\) must be more than max_age_days/);
  assert.deepEqual(validate({ ...ok, seen_days: 30 }), []);
});

test('dedupe keeps the first board and lists the others', () => {
  const jobs = dedupe([
    { title: 'Frontend Dev', company: 'Acme, Inc.', url: 'https://a/1', source: 'JobStreet' },
    { title: 'frontend dev', company: 'ACME Inc', url: 'https://b/1', source: 'Indeed' },
    { title: 'Backend Dev', company: 'Acme', url: 'https://a/2', source: 'JobStreet' },
  ]);
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].source, 'JobStreet');
  assert.deepEqual(jobs[0].alsoOn, ['https://b/1']);
});

test('dedupe keeps the same title in two different cities apart', () => {
  const jobs = dedupe([
    { title: 'Frontend Dev', company: 'Acme', location: 'Makati City, Metro Manila', url: 'https://a/1' },
    { title: 'Frontend Dev', company: 'Acme', location: 'Cebu City, Cebu', url: 'https://a/2' },
    { title: 'Frontend Dev', company: 'Acme', location: 'Makati, Philippines', url: 'https://b/1' },
    { title: 'Frontend Dev', company: 'Acme', location: '', url: 'https://c/1' },
  ]);
  assert.deepEqual(jobs.map((j) => [j.url, j.alsoOn]), [['https://a/1', ['https://b/1', 'https://c/1']], ['https://a/2', []]]);
});

test('sameLocation ignores spelling differences but not different places', () => {
  assert.equal(sameLocation('Makati City', 'Makati, Metro Manila'), true);
  assert.equal(sameLocation('Taguig', ''), true);
  assert.equal(sameLocation('Remote', 'Pasig'), true);
  assert.equal(sameLocation('Makati City', 'Cebu City'), false);
  assert.equal(sameLocation('Taguig City, Metro Manila', 'Makati City, Metro Manila'), false, 'two cities in one metro area');
  assert.equal(sameLocation('Makati, National Capital Region, Philippines', 'Makati City, Metro Manila'), true);
  assert.equal(sameLocation('Metro Manila', 'Taguig City'), true, 'a region-only location could be any city in it');
  assert.equal(sameLocation('Metro Manila, Philippines', 'Philippines'), true);
});

test('updateSeen counts only new postings and forgets old ones', () => {
  const seen = { old: '2026-07-01', recent: '2026-11-01', a: '2026-11-20' };
  const counts = updateSeen(seen, [{ key: 'a' }, { key: 'b' }, { key: 'c' }, {}], '2026-11-21', 90);
  assert.deepEqual(counts, { marked: 2, pruned: 1, total: 4 });
  assert.deepEqual(Object.keys(seen).sort(), ['a', 'b', 'c', 'recent']);
  assert.equal(seen.a, '2026-11-21', 'a posting seen again is dated by its latest sighting');
  const stale = { reposted: '2026-01-01' };
  assert.deepEqual(updateSeen(stale, [{ key: 'reposted' }], '2026-11-21', 90), { marked: 0, pruned: 0, total: 1 });
  assert.deepEqual(stale, { reposted: '2026-11-21' }, 'a re-posted old id is remembered, not forgotten');
});

test('filter drops seen postings and excluded titles/locations', () => {
  const jobs = [
    { key: 'a', title: 'Senior Staff Engineer', location: 'Makati' },
    { key: 'b', title: 'React Developer', location: 'Cebu City' },
    { key: 'c', title: 'React Developer', location: 'Taguig' },
    { key: 'd', title: 'Frontend Developer', location: 'Remote' },
  ];
  const config = { search: { exclude_title: ['\\bstaff\\b'], exclude_location: ['cebu'] } };
  const { kept, counts } = filter(jobs, config, { d: '2026-11-20' });
  assert.deepEqual(kept.map((j) => j.key), ['c']);
  assert.deepEqual(counts, { skippedSeen: 1, skippedByFilter: 2 });
  assert.equal(filter(jobs, config, { d: '2026-11-20' }, { includeSeen: true }).kept.length, 2);
});

test('parseJson ignores the update notice opencli prints after the result', () => {
  assert.deepEqual(parseJson('[\n {"a": 1}\n]\n\n  Update available: v1.8.8 → v2.0.2\n  Run: npm install -g x'), [{ a: 1 }]);
  assert.deepEqual(parseJson('{"ok":true}'), { ok: true });
});

test('envelopeData returns opencli\'s data and turns a failed envelope into an error', () => {
  assert.deepEqual(envelopeData('{"ok":true,"data":[{"a":1}]}\n\n  Extension update available'), [{ a: 1 }]);
  assert.equal(envelopeData('{"ok":true,"data":"\\"Example\\""}'), '"Example"');
  assert.throws(() => envelopeData('{"ok":false,"error":{"code":"AUTH_REQUIRED","message":"Sign in","exitCode":1}}'), /^Error: AUTH_REQUIRED: Sign in$/);
});

test('filter reports already-seen postings that turned up again', () => {
  const { kept, seenAgain } = filter([{ key: 'a', title: 'x' }, { key: 'b', title: 'y' }], {}, { a: '2026-11-01' });
  assert.deepEqual(kept.map((j) => j.key), ['b']);
  assert.deepEqual(seenAgain, ['a']);
  assert.deepEqual(filter([{ key: 'a', title: 'x' }], {}, { a: '2026-11-01' }, { includeSeen: true }).seenAgain, []);
});

test('mark-seen keeps a long-running posting remembered while it keeps turning up', () => {
  const dir = mkdtempSync(join(tmpdir(), 'jobhunt-seen-'));
  try {
    const daysAgo = (n) => localDate('UTC', new Date(Date.now() - n * 86_400_000));
    const seenFile = join(dir, 'seen.json');
    writeFileSync(seenFile, JSON.stringify({ live: daysAgo(100), gone: daysAgo(100) }));
    const raw = join(dir, 'raw.json');
    writeFileSync(raw, JSON.stringify({ seenAgain: ['live'], jobs: [{ key: 'new' }] }));
    assert.deepEqual(markSeen(raw, { timezone: 'UTC', seen_days: 90 }, seenFile), { marked: 1, pruned: 1, total: 2 });
    const seen = JSON.parse(readFileSync(seenFile, 'utf8'));
    assert.deepEqual(Object.keys(seen).sort(), ['live', 'new']);
    assert.equal(seen.live, localDate('UTC'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
