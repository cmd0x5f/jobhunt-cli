// Loads config.yaml and resolves the project's data paths.

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const paths = {
  config: join(ROOT, 'config.yaml'),
  profile: join(ROOT, 'profile'),
  cv: join(ROOT, 'profile', 'cv.json'),
  workLog: join(ROOT, 'profile', 'work-log.md'),
  data: join(ROOT, 'data'),
  leads: join(ROOT, 'data', 'leads'),
  seen: join(ROOT, 'data', 'state', 'seen.json'),
  applications: join(ROOT, 'data', 'applications.json'),
};

export const expandHome = (p) => (p.startsWith('~/') ? join(homedir(), p.slice(2)) : p);

/** config.yaml as an object. Throws a message a new user can act on when it is missing or broken. */
export function loadConfig(file = paths.config) {
  if (!existsSync(file)) {
    throw new Error(`No config.yaml found. Copy config.example.yaml to config.yaml and edit it, or run /setup in Claude Code.`);
  }
  const config = YAML.parse(readFileSync(file, 'utf8')) ?? {};
  const problems = validate(config);
  if (problems.length) throw new Error(`config.yaml has problems:\n- ${problems.join('\n- ')}`);
  return config;
}

export function validate(config) {
  const problems = [];
  try {
    new Intl.DateTimeFormat('en', { timeZone: config.timezone });
  } catch {
    problems.push(`timezone "${config.timezone}" is not an IANA time zone (e.g. Asia/Manila, Europe/London)`);
  }
  if (!(config.max_age_days > 0)) problems.push('max_age_days must be a positive number');
  if (config.seen_days != null && !(config.seen_days > (config.max_age_days ?? 0))) {
    problems.push(`seen_days (${config.seen_days}) must be more than max_age_days, or old postings come back as new`);
  }
  const sources = config.sources ?? {};
  const enabled = Object.entries(sources).filter(([, s]) => s?.enabled);
  if (!enabled.length) problems.push('enable at least one board under sources:');
  for (const [name, s] of enabled) {
    if (!Array.isArray(s.keywords) || !s.keywords.length) problems.push(`sources.${name}.keywords needs at least one keyword`);
  }
  for (const key of ['exclude_title', 'exclude_location']) {
    for (const re of config.search?.[key] ?? []) {
      try { new RegExp(re, 'i'); } catch { problems.push(`search.${key}: "${re}" is not a valid regular expression`); }
    }
  }
  const weights = config.scoring?.weights;
  if (weights) {
    const sum = Object.values(weights).reduce((a, b) => a + b, 0);
    if (sum !== 100) problems.push(`scoring.weights add up to ${sum}, not 100`);
  }
  return problems;
}

/** Where finished CVs, letters and spreadsheets go (delivery.folder, default data/output). */
export const outputDir = (config) => resolve(ROOT, expandHome(config.delivery?.folder ?? 'data/output'));
