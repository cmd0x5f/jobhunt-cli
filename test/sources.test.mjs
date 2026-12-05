// The board modules' row → job mapping, with fixtures shaped like what each board returns. The in-page
// scraping itself needs a real browser; this covers everything after it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ageDays } from '../src/dates.mjs';
import { SOURCES } from '../src/scrape.mjs';
import { toJob as indeed } from '../src/sources/indeed.mjs';
import { toJob as jobstreet } from '../src/sources/jobstreet.mjs';
import { toJob as kalibrr } from '../src/sources/kalibrr.mjs';
import { toJob as linkedin } from '../src/sources/linkedin.mjs';
import { searchUrl, toJob as upwork } from '../src/sources/upwork.mjs';

const now = new Date('2026-11-21T02:00:00Z');
const age = (t) => ageDays(t, 'Asia/Manila', now);
const FIELDS = ['key', 'source', 'id', 'title', 'company', 'location', 'setup', 'type', 'salary', 'postedAt', 'posted', 'url', 'description'];
const hasContract = (job) => assert.deepEqual(FIELDS.filter((f) => !(f in job)), [], 'job is missing fields from docs/adding-a-board.md');

test('every board module has a name and a search function', () => {
  for (const [key, s] of Object.entries(SOURCES)) {
    assert.equal(typeof s.name, 'string', key);
    assert.equal(typeof s.search, 'function', key);
    if (s.fillDetails) assert.equal(typeof s.fillDetails, 'function', key);
  }
});

test('JobStreet: rendered search result → job', () => {
  const salary = { hideSalary: false, displayValue: '₱80,000 – ₱100,000 per month' };
  const row = {
    id: '88001', title: 'Frontend Developer', abstract: 'Build our checkout', advertiser: { name: 'Acme Pay' },
    location: { displayName: { text: 'Makati City, Metro Manila' } }, workArrangements: [{ label: { text: 'Hybrid' } }],
    cjs: { workTypes: [{ 'name({"locale":"en-PH"})': 'Full time' }], salary },
    listedAt: { dateTimeUtc: '2026-11-20T03:00:00Z', 'label({"context":"JOB_POSTED","length":"SHORT"})': '1d ago' },
  };
  const job = jobstreet(row, 'ph.jobstreet.com');
  hasContract(job);
  assert.equal(job.key, 'jobstreet:88001');
  assert.equal(job.company, 'Acme Pay');
  assert.equal(job.location, 'Makati City, Metro Manila');
  assert.equal(job.setup, 'Hybrid');
  assert.equal(job.type, 'Full time');
  assert.equal(job.salary, '₱80,000 – ₱100,000 per month');
  assert.equal(job.postedAt, '2026-11-20T03:00:00Z');
  assert.equal(job.posted, '1d ago');
  assert.equal(job.url, 'https://ph.jobstreet.com/job/88001');
  assert.equal(job.teaser, 'Build our checkout');
  assert.equal(job.salaryHidden, '');
  // A salary the employer hid is kept apart from `salary`, which stays blank.
  const hidden = jobstreet({ ...row, cjs: { salary: { ...salary, hideSalary: true } }, salary: { period: 'monthly', min: 19000, max: 19000, currency: 'PHP' } }, 'ph.jobstreet.com');
  assert.equal(hidden.salary, '');
  assert.equal(hidden.salaryHidden, 'PHP 19,000 (monthly)');
  assert.equal(jobstreet({ ...row, cjs: { salary: { hideSalary: true } }, salary: { period: 'monthly', min: 60000, max: 80000, currency: 'PHP' } }, 'ph.jobstreet.com').salaryHidden, 'PHP 60,000 – 80,000 (monthly)');
  assert.equal(jobstreet({ id: '1', organisation: { name: 'Direct Co' } }, 'my.jobstreet.com').company, 'Direct Co');
});

test('Kalibrr: keeps fresh postings in the configured country', () => {
  const ctx = { country: 'Philippines', cutoff: new Date('2026-11-18T00:00:00Z'), chars: 20 };
  const row = { id: 42, name: 'React Engineer', company: 'Beta', companyCode: 'beta', slug: 'react-engineer', country: 'Philippines', city: 'Pasig', region: 'Metro Manila', wfh: false, hybrid: true, tenure: 'Full time', activated: '2026-11-20T00:00:00Z', salary: '60000 90000 PHP monthly', description: 'x'.repeat(50) };
  const job = kalibrr(row, ctx);
  hasContract(job);
  assert.equal(job.id, '42');
  assert.equal(job.setup, 'Hybrid');
  assert.equal(job.location, 'Pasig, Metro Manila');
  assert.equal(job.url, 'https://www.kalibrr.com/c/beta/jobs/42/react-engineer');
  assert.equal(job.description.length, 20);
  assert.equal(kalibrr({ ...row, wfh: true }, ctx).setup, 'Remote');
  assert.equal(kalibrr({ ...row, country: 'Indonesia' }, ctx), null);
  assert.equal(kalibrr({ ...row, activated: '2026-11-01T00:00:00Z' }, ctx), null);
});

test('Indeed: setup, type and salary come from the card', () => {
  const job = indeed({ jk: 'abc123', title: 'Frontend Developer (Work From Home)', company: 'Gamma', location: 'Remote', attrs: ['₱70,000 - ₱90,000 a month', 'Full-time', 'Urgently hiring'], text: 'card text' }, { host: 'ph.indeed.com', maxAgeDays: 3 });
  hasContract(job);
  assert.equal(job.setup, 'Remote');
  assert.equal(job.type, 'Full-time');
  assert.equal(job.salary, '₱70,000 - ₱90,000 a month');
  assert.equal(job.url, 'https://ph.indeed.com/viewjob?jk=abc123');
  assert.match(job.description, /^\(Listing card only/);
  assert.equal(indeed({ jk: 'x', title: 'Dev', location: 'Hybrid work in Taguig' }, { host: 'ph.indeed.com', maxAgeDays: 3 }).setup, 'Hybrid');
});

test('LinkedIn: id from the URL, drops postings too old or undated', () => {
  const ctx = { maxAgeDays: 3, ageDays: age };
  const job = linkedin({ url: 'https://www.linkedin.com/jobs/view/4012345678/?trk=x', title: 'UI Engineer', company: 'Delta', location: 'Taguig (Hybrid)', listed: '2026-11-20' }, ctx);
  hasContract(job);
  assert.equal(job.key, 'linkedin:4012345678');
  assert.equal(job.url, 'https://www.linkedin.com/jobs/view/4012345678/');
  assert.equal(job.setup, 'Hybrid');
  assert.equal(job.postedAt, '2026-11-20');
  assert.equal(linkedin({ url: 'https://www.linkedin.com/jobs/view/1/', listed: '2026-11-01' }, ctx), null);
  assert.equal(linkedin({ url: 'https://www.linkedin.com/jobs/view/1/', listed: '' }, ctx), null);
  assert.equal(linkedin({ url: '', listed: '2026-11-20' }, ctx), null);
});

test('Upwork: tile → gig with client details, old gigs dropped', () => {
  const ctx = { maxAgeDays: 3, ageDays: age, chars: 3500 };
  const tile = { uid: '1890', title: 'Next.js dashboard', url: 'https://www.upwork.com/jobs/~01', posted: 'Posted 2 hours ago · Worldwide', proposals: '5 to 10', paymentVerified: true, spent: '$10K+ spent', clientLocation: 'Australia', jobType: 'Hourly', duration: '1 to 3 months', budget: '$30.00 - $50.00', skills: ['React', 'Next.js'], description: 'We need' };
  const job = upwork(tile, ctx);
  hasContract(job);
  assert.equal(job.company, 'Upwork client (Australia)');
  assert.equal(job.posted, '2 hours ago');
  assert.equal(job.type, 'Hourly · 1 to 3 months');
  assert.equal(job.upwork.clientSpent, '$10K+ spent');
  assert.equal(upwork({ ...tile, spent: '$10K+spent' }, ctx).upwork.clientSpent, '$10K+ spent');
  assert.deepEqual(job.upwork.skills, ['React', 'Next.js']);
  assert.equal(upwork({ ...tile, posted: 'Posted 2 weeks ago' }, ctx), null);
});

test('Upwork: searches verified clients only unless turned off, and marks their gigs verified', () => {
  assert.match(searchUrl('react next', {}), /[?&]payment_verified=1(&|$)/);
  assert.match(searchUrl('react next', {}), /q=react\+next/);
  assert.doesNotMatch(searchUrl('react', { verified_only: false }), /payment_verified/);
  const ctx = { maxAgeDays: 3, ageDays: age, chars: 100 };
  assert.equal(upwork({ uid: '1', posted: '2 hours ago' }, { ...ctx, verifiedOnly: true }).upwork.paymentVerified, true);
  assert.equal(upwork({ uid: '1', posted: '2 hours ago' }, ctx).upwork.paymentVerified, false);
});
