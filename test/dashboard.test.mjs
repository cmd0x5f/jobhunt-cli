import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { buildModel } from '../src/dashboard/model.mjs';
import { renderDashboard } from '../src/dashboard/render.mjs';

const dir = mkdtempSync(join(tmpdir(), 'jobhunt-dash-'));
const leadsDir = join(dir, 'leads');
mkdirSync(leadsDir);
after(() => rmSync(dir, { recursive: true, force: true }));
const put = (name, data) => writeFileSync(join(leadsDir, name), JSON.stringify(data));

put('raw-2026-11-20.json', { counts: { scraped: 120 }, sources: { JobStreet: { ok: true, found: 90 }, LinkedIn: { ok: false, found: 0, error: 'Navigation rejected' } } });
put('raw-2026-11-21.json', { counts: { scraped: 100 }, sources: { JobStreet: { ok: true, found: 80 }, LinkedIn: { ok: true, found: 20 } } });
put('raw-2026-11-21-linkedin.json', { counts: { scraped: 5 }, sources: { LinkedIn: { ok: true, found: 5 } } }); // retry file: ignored
put('scored-2026-11-10.json', { jobs: [{ match: 90 }, { match: 50 }] });
put('scored-2026-11-20.json', { jobs: [{ match: 80 }, { match: 60 }, { match: 40 }] });
put('scored-2026-11-21.json', { jobs: [
  { position: 'Frontend <script>alert(1)</script>', company: 'Acme', match: 72, url: 'javascript:alert(1)', source: 'JobStreet' },
  { position: 'React Dev', company: 'Beta', match: 91, url: 'https://beta.example/jobs/1', source: 'LinkedIn' },
] });
const appsFile = join(dir, 'applications.json');
writeFileSync(appsFile, JSON.stringify({ applications: [
  { id: 'a', company: 'Acme', position: 'FE', status: 'applied', created: '2026-11-01', updated: '2026-11-05', history: [] },
  { id: 'b', company: 'Beta', position: 'React', status: 'interview', created: '2026-11-15', updated: '2026-11-19', history: [] },
  { id: 'c', company: 'Gamma', position: 'UI', status: 'rejected', created: '2026-11-02', updated: '2026-11-12', history: [] },
] }));

const model = buildModel({ leadsDir, applicationsFile: appsFile, today: '2026-11-21', minMatch: 70 });

test('model: week-over-week numbers, latest leads, pipeline and follow-ups', () => {
  assert.equal(model.latest, '2026-11-21');
  assert.equal(model.kpis.shortlisted7, 5);
  assert.equal(model.kpis.shortlistedPrev7, 2);
  assert.equal(model.kpis.strong7, 3);
  assert.equal(model.kpis.active, 2);
  assert.equal(model.kpis.interviews, 1);
  assert.deepEqual(model.topLeads.map((j) => j.match), [91, 72]);
  assert.equal(model.pipeline.applied, 1);
  assert.deepEqual(model.followUps.map((a) => [a.company, a.waitingDays]), [['Acme', 16]]);
});

test('model: board health uses the newest run and ignores per-board retry files', () => {
  const linkedin = model.boards.find((b) => b.name === 'LinkedIn');
  assert.equal(linkedin.last.ok, true);
  assert.equal(linkedin.last.found, 20);
  assert.deepEqual(linkedin.runs.map((r) => r.ok), [false, true]);
});

test('render escapes posting text and drops non-http links', () => {
  const html = renderDashboard(model);
  assert.ok(!html.includes('<script>alert(1)'), 'raw script tag from a posting reached the page');
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('javascript:'));
  assert.ok(html.includes('href="https://beta.example/jobs/1"'));
  assert.match(html, /text-anchor="end">21 Nov<\/text>/, "today's chart label is right-aligned so it isn't cut off");
});

test('render handles a brand-new install with no data', () => {
  const html = renderDashboard(buildModel({ leadsDir: join(dir, 'nope'), applicationsFile: join(dir, 'nope.json'), today: '2026-11-21' }));
  assert.match(html, /No hunts yet/);
  assert.match(html, /Nothing tracked yet/);
});

test('render warns when the hunt has stopped running', () => {
  const stale = renderDashboard({ ...model, today: '2026-11-30' });
  assert.match(stale, /No hunt for 9 days/);
  assert.match(stale, /no runs in the last 7 days/);
  assert.doesNotMatch(renderDashboard(model), /No hunt for/);
});
