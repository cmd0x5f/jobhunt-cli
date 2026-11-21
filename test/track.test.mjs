import assert from 'node:assert/strict';
import { test } from 'node:test';
import { find, track } from '../src/track.mjs';

test('track creates, updates and finds applications', () => {
  const data = { applications: [] };
  assert.throws(() => track(data, 'https://jobs/1', 'applied'), /pass --company/);
  track(data, 'https://jobs/1?ref=x', 'drafted', { company: 'Acme Pay', position: 'Frontend Dev', match: 84 }, '2026-11-20');
  track(data, 'acme', 'applied', { note: 'via JobStreet' }, '2026-11-21');
  const [app] = data.applications;
  assert.equal(app.status, 'applied');
  assert.equal(app.url, 'https://jobs/1?ref=x');
  assert.equal(app.match, 84);
  assert.deepEqual(app.history, [{ date: '2026-11-20', status: 'drafted' }, { date: '2026-11-21', status: 'applied', note: 'via JobStreet' }]);
  assert.equal(find(data, 'https://jobs/1/'), app);
  assert.throws(() => track(data, 'acme', 'hired'), /Unknown status/);
});

test('an ambiguous name asks for something more specific', () => {
  const data = { applications: [] };
  track(data, 'a', 'drafted', { company: 'Acme', position: 'Frontend' });
  track(data, 'b', 'drafted', { company: 'Acme', position: 'Backend' });
  assert.throws(() => find(data, 'acme'), /matches 2 applications/);
  assert.equal(find(data, 'acme backend').id, 'b');
});
