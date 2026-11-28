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

// Words every board sprinkles into locations; they say nothing about *which* place a posting is in.
const GENERIC_PLACE = new Set(['city', 'metro', 'province', 'region', 'national', 'capital', 'ncr', 'of', 'the', 'and', 'area', 'district', 'philippines', 'indonesia', 'malaysia', 'singapore', 'ph', 'id', 'my', 'sg']);
// "Metro Manila", "Metro Cebu": a region spanning several cities, so it can't tell two postings apart.
const placeWords = (loc) => new Set(normalize(loc).replace(/\bmetro [a-z]+/g, ' ').split(' ').filter((w) => w && !GENERIC_PLACE.has(w)));

/**
 * Could two locations be the same posting? Boards spell places differently ("Makati City" vs "Makati,
 * Metro Manila"), so they match when either is blank or remote, or when they share a place name. Only
 * two clearly different places ("Makati" vs "Cebu") keep same-titled jobs apart.
 */
export function sameLocation(a = '', b = '') {
  if (/remote|anywhere|work from home|wfh/i.test(`${a} ${b}`)) return true;
  const wa = placeWords(a);
  const wb = placeWords(b);
  if (!wa.size || !wb.size) return true;
  return [...wa].some((w) => wb.has(w));
}

/**
 * Same title + company (and a compatible location) on several boards → one job; the others' URLs go in
 * `alsoOn`. A company hiring the same title in two cities stays two jobs.
 */
export function dedupe(jobs) {
  const byKey = new Map();
  for (const j of jobs) {
    const k = `${normalize(j.title)}|${normalize(j.company)}`;
    const group = byKey.get(k) ?? [];
    const match = group.find((g) => sameLocation(g.location, j.location));
    if (match) {
      if (j.url && j.url !== match.url && !match.alsoOn.includes(j.url)) match.alsoOn.push(j.url);
    } else {
      group.push({ ...j, alsoOn: [] });
    }
    byKey.set(k, group);
  }
  return [...byKey.values()].flat();
}

/**
 * Drops already-reported postings and those matching search.exclude_title / exclude_location. `seenAgain`
 * lists the already-reported keys that turned up again, so mark-seen can refresh them.
 */
export function filter(jobs, config, seen = {}, { includeSeen = false } = {}) {
  const titleRes = (config.search?.exclude_title ?? []).map((r) => new RegExp(r, 'i'));
  const locationRes = (config.search?.exclude_location ?? []).map((r) => new RegExp(r, 'i'));
  const counts = { skippedSeen: 0, skippedByFilter: 0 };
  const seenAgain = [];
  const kept = jobs.filter((j) => {
    if (!includeSeen && seen[j.key]) { counts.skippedSeen++; seenAgain.push(j.key); return false; }
    if (titleRes.some((r) => r.test(j.title ?? '')) || locationRes.some((r) => r.test(j.location ?? ''))) {
      counts.skippedByFilter++;
      return false;
    }
    return true;
  });
  return { kept, counts, seenAgain };
}

const loadSeen = (file = paths.seen) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {});

/** How long a posting stays in the seen-list (config `seen_days`, default 90). */
export const seenDays = (config) => config.seen_days ?? 90;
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
  const { kept: jobs, counts, seenAgain } = filter(deduped, config, loadSeen(), { includeSeen });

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
  writeFileSync(outFile, JSON.stringify({ runAt: new Date().toISOString(), maxAgeDays, sources, counts: { scraped: deduped.length, ...counts }, seenAgain, jobs }, null, 2));
  console.error(JSON.stringify({ sources, counts: { scraped: deduped.length, ...counts }, kept: jobs.length }));
  return outFile;
}

/**
 * Records `jobs`' keys in `seen`, dated `today` (the last day each was seen, so a board re-posting an old
 * id keeps it remembered), and forgets entries not seen for `keepDays`, so the list doesn't grow forever.
 * Mutates `seen`; returns how many were new, forgotten and remembered.
 */
export function updateSeen(seen, jobs, today, keepDays = 90) {
  let marked = 0;
  for (const j of jobs) {
    if (!j.key) continue;
    if (!seen[j.key]) marked++;
    seen[j.key] = today;
  }
  let pruned = 0;
  const cutoff = Date.parse(today) - keepDays * 86_400_000;
  for (const [key, date] of Object.entries(seen)) {
    if (Date.parse(date) < cutoff) { delete seen[key]; pruned++; }
  }
  return { marked, pruned, total: Object.keys(seen).length };
}

/**
 * Records every job's key in `file` as already reported, so later runs skip it, and refreshes the date of
 * already-reported postings that turned up again (`seenAgain`), so a long-running posting is never forgotten.
 */
export function markSeen(file, config, seenFile = paths.seen) {
  const { jobs = [], seenAgain = [] } = JSON.parse(readFileSync(file, 'utf8'));
  const seen = loadSeen(seenFile);
  const counts = updateSeen(seen, [...jobs, ...seenAgain.map((key) => ({ key }))], localDate(config.timezone), seenDays(config));
  mkdirSync(dirname(seenFile), { recursive: true });
  writeFileSync(seenFile, JSON.stringify(seen, null, 2));
  return counts;
}
