// Collects fresh postings from every enabled board into data/leads/raw-YYYY-MM-DD.json.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { paths } from './config.mjs';
import { ageDays, localDate } from './dates.mjs';
import indeed from './sources/indeed.mjs';
import jobstreet from './sources/jobstreet.mjs';
import kalibrr from './sources/kalibrr.mjs';
import linkedin from './sources/linkedin.mjs';
import upwork from './sources/upwork.mjs';

// config key → board module. Order matters: when the same posting is on several boards, the first
// one wins, so boards with full descriptions (JobStreet, Kalibrr) come before card-only ones.
export const SOURCES = { jobstreet, kalibrr, indeed, linkedin, upwork };

const normalize = (s = '') => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Same title + company on several boards → one job; the others' URLs go in `alsoOn`. */
export function dedupe(jobs) {
  const byKey = new Map();
  for (const j of jobs) {
    const k = `${normalize(j.title)}|${normalize(j.company)}`;
    if (byKey.has(k)) byKey.get(k).alsoOn.push(j.url);
    else byKey.set(k, { ...j, alsoOn: [] });
  }
  return [...byKey.values()];
}

/** Drops already-reported postings and those matching search.exclude_title / exclude_location. */
export function filter(jobs, config, seen = {}, { includeSeen = false } = {}) {
  const titleRes = (config.search?.exclude_title ?? []).map((r) => new RegExp(r, 'i'));
  const locationRes = (config.search?.exclude_location ?? []).map((r) => new RegExp(r, 'i'));
  const counts = { skippedSeen: 0, skippedByFilter: 0 };
  const kept = jobs.filter((j) => {
    if (!includeSeen && seen[j.key]) { counts.skippedSeen++; return false; }
    if (titleRes.some((r) => r.test(j.title ?? '')) || locationRes.some((r) => r.test(j.location ?? ''))) {
      counts.skippedByFilter++;
      return false;
    }
    return true;
  });
  return { kept, counts };
}

const loadSeen = () => (existsSync(paths.seen) ? JSON.parse(readFileSync(paths.seen, 'utf8')) : {});
const firstLine = (e) => String(e.message || e).split('\n')[0].slice(0, 300);

/** Scrapes every enabled board (or just `only`) and writes the day's raw file. Returns its path. */
export function scrape(config, { only = null, includeSeen = false } = {}) {
  const tz = config.timezone;
  const maxAgeDays = config.max_age_days;
  const base = { maxAgeDays, tz, chars: config.description_chars ?? 3500, cutoff: new Date(Date.now() - maxAgeDays * 86_400_000), ageDays: (t) => ageDays(t, tz) };
  const enabled = Object.entries(config.sources).filter(([key, s]) => s?.enabled && (!only || key === only.toLowerCase()));
  if (only && !enabled.length) throw new Error(`"${only}" is not an enabled board. Enabled: ${Object.keys(config.sources).filter((k) => config.sources[k]?.enabled).join(', ')}`);

  const sources = {};
  let all = [];
  for (const [key, cfg] of enabled) {
    const source = SOURCES[key];
    if (!source) { sources[key] = { ok: false, found: 0, error: `no board module named "${key}" in src/sources/` }; continue; }
    try {
      const jobs = source.search({ ...base, cfg });
      sources[source.name] = { ok: true, found: jobs.length };
      all = all.concat(jobs);
    } catch (e) {
      sources[source.name] = { ok: false, found: 0, error: firstLine(e) };
    }
  }

  const deduped = dedupe(all);
  const { kept: jobs, counts } = filter(deduped, config, loadSeen(), { includeSeen });

  for (const [key, cfg] of enabled) {
    const source = SOURCES[key];
    if (!source?.fillDetails || !sources[source.name]?.ok) continue;
    try {
      source.fillDetails(jobs.filter((j) => j.source === source.name), { ...base, cfg });
    } catch (e) {
      sources[source.name].detailsError = firstLine(e);
    }
  }

  mkdirSync(paths.leads, { recursive: true });
  const outFile = join(paths.leads, `raw-${localDate(tz)}${only ? `-${only.toLowerCase()}` : ''}.json`);
  writeFileSync(outFile, JSON.stringify({ runAt: new Date().toISOString(), maxAgeDays, sources, counts: { scraped: deduped.length, ...counts }, jobs }, null, 2));
  console.error(JSON.stringify({ sources, counts: { scraped: deduped.length, ...counts }, kept: jobs.length }));
  return outFile;
}

/** Records every job's key in `file` as already reported, so later runs skip it. */
export function markSeen(file, config) {
  const { jobs = [] } = JSON.parse(readFileSync(file, 'utf8'));
  const seen = loadSeen();
  const today = localDate(config.timezone);
  for (const j of jobs) if (j.key && !seen[j.key]) seen[j.key] = today;
  mkdirSync(dirname(paths.seen), { recursive: true });
  writeFileSync(paths.seen, JSON.stringify(seen, null, 2));
  return { marked: jobs.length, total: Object.keys(seen).length };
}
