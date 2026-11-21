// Turns the data folder into the numbers the dashboard shows. Pure apart from reading files, so it is tested
// on its own. The dashboard answers: what's new today worth my time, where do my applications stand, is the
// hunt finding enough, and are the boards healthy.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLOSED, STATUSES } from '../track.mjs';

const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** { date: object } for every data/leads/<prefix>-YYYY-MM-DD.json (per-board retry files are skipped). */
function byDate(leadsDir, prefix) {
  if (!existsSync(leadsDir)) return {};
  const out = {};
  for (const f of readdirSync(leadsDir)) {
    const m = f.match(new RegExp(`^${prefix}-(\\d{4}-\\d{2}-\\d{2})\\.json$`));
    if (m) { const d = readJson(join(leadsDir, f)); if (d) out[m[1]] = d; }
  }
  return out;
}

export function buildModel({ leadsDir, applicationsFile, today, minMatch = 70, windowDays = 30, followUpDays = 10 }) {
  const raw = byDate(leadsDir, 'raw');
  const scored = byDate(leadsDir, 'scored');
  const dates = [...new Set([...Object.keys(raw), ...Object.keys(scored)])].sort();
  const inWindow = (d, n) => daysBetween(d, today) < n && daysBetween(d, today) >= 0;

  const days = dates.filter((d) => inWindow(d, windowDays)).map((date) => {
    const jobs = scored[date]?.jobs ?? [];
    const strong = jobs.filter((j) => (j.match ?? 0) >= minMatch).length;
    return { date, scraped: raw[date]?.counts?.scraped ?? null, shortlisted: jobs.length, strong };
  });

  const sum = (from, to, key) => days.filter((d) => daysBetween(d.date, today) >= from && daysBetween(d.date, today) < to).reduce((s, d) => s + d[key], 0);

  // Latest day that has a shortlist; its leads are "today's" (even if the run was yesterday).
  const latest = Object.keys(scored).sort().pop() ?? null;
  const topLeads = latest ? [...scored[latest].jobs].sort((a, b) => (b.match ?? 0) - (a.match ?? 0)) : [];

  // Board health from the newest raw file each board appears in.
  const boards = {};
  for (const date of Object.keys(raw).sort()) {
    for (const [name, s] of Object.entries(raw[date].sources ?? {})) {
      const b = (boards[name] ??= { name, lastOk: null, runs: [] });
      b.last = { date, ok: s.ok, found: s.found, error: s.error ?? s.detailsError ?? null, detailsError: s.detailsError ?? null };
      if (s.ok) b.lastOk = date;
      if (inWindow(date, 7)) b.runs.push({ date, ok: s.ok, found: s.found });
    }
  }

  const applications = (existsSync(applicationsFile) ? readJson(applicationsFile)?.applications : null) ?? [];
  const pipeline = Object.fromEntries(STATUSES.map((s) => [s, applications.filter((a) => a.status === s).length]));
  const followUps = applications
    .filter((a) => a.status === 'applied' && daysBetween(a.updated ?? a.created, today) >= followUpDays)
    .map((a) => ({ ...a, waitingDays: daysBetween(a.updated ?? a.created, today) }));

  return {
    today,
    minMatch,
    latest,
    kpis: {
      shortlisted7: sum(0, 7, 'shortlisted'),
      shortlistedPrev7: sum(7, 14, 'shortlisted'),
      strong7: sum(0, 7, 'strong'),
      strongPrev7: sum(7, 14, 'strong'),
      active: applications.filter((a) => !CLOSED.has(a.status) && a.status !== 'drafted').length,
      interviews: applications.filter((a) => a.status === 'interview').length,
      offers: applications.filter((a) => a.status === 'offer' || a.status === 'accepted').length,
    },
    days,
    topLeads,
    boards: Object.values(boards).sort((a, b) => a.name.localeCompare(b.name)),
    pipeline,
    followUps,
    applications: [...applications].sort((a, b) => (b.updated ?? b.created ?? '').localeCompare(a.updated ?? a.created ?? '')),
  };
}
