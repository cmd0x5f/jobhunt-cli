import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseJson } from '../src/browser.mjs';
import { validate } from '../src/config.mjs';
import { ageDays, localDate } from '../src/dates.mjs';
import { dedupe, filter } from '../src/scrape.mjs';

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
