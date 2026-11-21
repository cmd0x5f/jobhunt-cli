// Application tracker: data/applications.json, one entry per job the user is pursuing, with a status history.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { paths } from './config.mjs';

// In pipeline order; the dashboard's funnel uses it.
export const STATUSES = ['drafted', 'applied', 'screening', 'interview', 'offer', 'accepted', 'rejected', 'withdrawn', 'ghosted'];
export const CLOSED = new Set(['accepted', 'rejected', 'withdrawn', 'ghosted']);

export const load = (file = paths.applications) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { applications: [] });

export function save(data, file = paths.applications) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2));
}

const clean = (u = '') => u.replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();

/** The one application `ref` points at: exact id or URL first, then a unique company/position match. */
export function find(data, ref) {
  const exact = data.applications.find((a) => a.id === ref || (a.url && clean(a.url) === clean(ref)));
  if (exact) return exact;
  const r = ref.toLowerCase();
  const matches = data.applications.filter((a) => `${a.company} ${a.position}`.toLowerCase().includes(r));
  if (matches.length > 1) throw new Error(`"${ref}" matches ${matches.length} applications: ${matches.map((a) => `${a.company} (${a.position})`).join('; ')}. Be more specific or use the URL.`);
  return matches[0];
}

/**
 * Sets `ref`'s status (adding a history entry), creating the application when it doesn't exist yet and
 * `fields.company` is given. Returns the application.
 */
export function track(data, ref, status, fields = {}, date = new Date().toISOString().slice(0, 10)) {
  if (!STATUSES.includes(status)) throw new Error(`Unknown status "${status}". Use one of: ${STATUSES.join(', ')}`);
  let app = find(data, ref);
  if (!app) {
    if (!fields.company) throw new Error(`No tracked application matches "${ref}". To add it, pass --company (and --position, --url).`);
    app = { id: ref, company: fields.company, position: fields.position ?? '', url: fields.url ?? (/^https?:/.test(ref) ? ref : ''), source: fields.source ?? '', match: fields.match ?? null, created: date, status, history: [] };
    data.applications.push(app);
  }
  for (const k of ['position', 'url', 'source', 'match']) if (fields[k] != null && fields[k] !== '') app[k] = fields[k];
  app.status = status;
  app.updated = date;
  app.history.push({ date, status, ...(fields.note ? { note: fields.note } : {}) });
  return app;
}
