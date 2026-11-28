#!/usr/bin/env node
// jobhunt-cli command line. Claude Code's /hunt, /apply and /setup call these; you can too.
// `jobhunt help` (or `jobhunt <command> --help`) prints the usage below.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, outputDir, paths } from './config.mjs';
import { localDate } from './dates.mjs';
import { checkCover, checkCv, checkProposal, docxText } from './render/check.mjs';
import { renderDocuments } from './render/docx.mjs';
import { writeSheet } from './render/sheet.mjs';
import { markSeen, scrape, SOURCES } from './scrape.mjs';
import { which } from './which.mjs';
import * as tracker from './track.mjs';
import { buildModel } from './dashboard/model.mjs';
import { renderDashboard } from './dashboard/render.mjs';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const has = (cmd) => which(cmd) != null;

// One entry per command: [arguments, what it does]. `help` prints these.
export const USAGE = {
  doctor: ['', 'check that everything the daily run needs is in place'],
  scrape: ['[--only <board>] [--include-seen]', 'collect fresh postings → data/leads/raw-YYYY-MM-DD.json'],
  'mark-seen': ['<raw.json>', "don't report these postings again (forgets ones unseen for seen_days)"],
  lead: ['<url|key>', 'print one scraped posting (for /apply)'],
  render: ['<documents.json> [--out <dir>]', 'write tailored CVs, cover letters and proposals as .docx'],
  sheet: ['<scored.json> [--out <file.xlsx>]', "write the day's leads spreadsheet"],
  check: ['<cv.docx> [--upwork] [--terms <term>...] | --cover <letter.docx> | --proposal <proposal.docx>', 'ATS and format checks; exits 1 when a hard check fails'],
  preview: ['<file.docx> --out <dir>', 'render page 1 as an image for the one-page check'],
  track: ['<url|key|company> <status> [--company --position --url --source --match --note] | --list', 'record or list applications (data/applications.json)'],
  dashboard: ['', 'write data/dashboard.html (and a copy in the delivery folder)'],
};

export function helpText(only) {
  const line = (name) => `  jobhunt ${name}${USAGE[name][0] ? ` ${USAGE[name][0]}` : ''}\n      ${USAGE[name][1]}`;
  if (only) return `Usage:\n${line(only)}`;
  return `jobhunt: a job search that runs on your machine.\n\nCommands:\n${Object.keys(USAGE).map(line).join('\n')}\n\n  jobhunt help [command]    this text, or one command's usage\n  jobhunt --version         the installed version\n\nIn Claude Code, /setup, /hunt, /apply and /track drive these for you.`;
}

const [cmd, ...args] = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const commands = {
  scrape() {
    console.log(scrape(loadConfig(), { only: flag('--only'), includeSeen: args.includes('--include-seen') }));
  },

  'mark-seen'() {
    if (!args[0]) throw new Error('Usage: jobhunt mark-seen <data/leads/raw-YYYY-MM-DD.json>');
    const { marked, pruned, total } = markSeen(args[0], loadConfig());
    console.log(`Marked ${marked} new postings as seen${pruned ? `, forgot ${pruned} older than seen_days` : ''} (${total} remembered).`);
  },

  lead() {
    const want = (args[0] ?? '').replace(/[?#].*$/, '').replace(/\/+$/, '');
    if (!want) throw new Error('Usage: jobhunt lead <posting url | board:id key>');
    const files = existsSync(paths.leads) ? readdirSync(paths.leads).filter((f) => f.startsWith('raw-')).sort().reverse() : [];
    for (const f of files) {
      const job = JSON.parse(readFileSync(join(paths.leads, f), 'utf8')).jobs.find((j) => j.key === want || (j.url ?? '').replace(/[?#].*$/, '').replace(/\/+$/, '') === want);
      if (job) return console.log(JSON.stringify(job, null, 2));
    }
    throw new Error(`Not in any scraped file: ${args[0]}. Paste the posting text into /apply instead.`);
  },

  async render() {
    if (!args[0]) throw new Error('Usage: jobhunt render <documents.json> [--out <dir>]');
    const config = loadConfig();
    const out = flag('--out') ?? join(outputDir(config), 'CVs', localDate(config.timezone));
    for (const p of await renderDocuments(readJson(args[0]), out, { pageSize: config.documents?.page_size ?? 'A4', timezone: config.timezone })) console.log(p);
  },

  async sheet() {
    if (!args[0]) throw new Error('Usage: jobhunt sheet <scored.json> [--out <file.xlsx>]');
    const config = loadConfig();
    const out = flag('--out') ?? join(outputDir(config), `job-leads-${localDate(config.timezone)}.xlsx`);
    mkdirSync(join(out, '..'), { recursive: true });
    console.log(`Wrote ${await writeSheet(readJson(args[0]), out)} rows to ${out}`);
  },

  async check() {
    const profile = readJson(paths.cv);
    let result;
    if (args[0] === '--cover') result = checkCover(await docxText(args[1]), profile);
    else if (args[0] === '--proposal') result = checkProposal(await docxText(args[1]), profile);
    else if (args[0]) result = checkCv(await docxText(args[0]), profile, args.includes('--terms') ? args.slice(args.indexOf('--terms') + 1) : [], { upwork: args.includes('--upwork') });
    else throw new Error('Usage: jobhunt check <cv.docx> [--upwork] [--terms ...] | --cover <letter.docx> | --proposal <proposal.docx>');
    console.log(JSON.stringify(result));
    if (!result.ok) process.exitCode = 1;
  },

  preview() {
    const [file] = args;
    const out = flag('--out');
    if (!file || !out) throw new Error('Usage: jobhunt preview <file.docx> --out <dir>');
    mkdirSync(out, { recursive: true });
    // macOS Quick Look renders page 1 with no extra install; elsewhere LibreOffice (if installed) does.
    if (has('qlmanage')) {
      execFileSync('qlmanage', ['-t', '-s', '1400', '-o', out, file], { stdio: 'ignore' });
      return console.log(join(out, `${basename(file)}.png`));
    }
    const soffice = ['soffice', 'libreoffice'].find(has);
    if (!soffice) throw new Error('No previewer found: install LibreOffice (or use macOS) for the one-page check, or open the file and check it by eye.');
    execFileSync(soffice, ['--headless', '--convert-to', 'png', '--outdir', out, file], { stdio: 'ignore' });
    console.log(join(out, basename(file).replace(/\.docx$/, '.png')));
  },

  track() {
    const data = tracker.load();
    if (args[0] === '--list' || !args[0]) {
      if (!data.applications.length) return console.log('No tracked applications yet. Add one: jobhunt track <url> drafted --company "<Company>" --position "<Role>"');
      for (const a of data.applications) console.log(`${a.status.padEnd(10)} ${a.updated ?? a.created}  ${a.company} — ${a.position}${a.match != null ? ` (${a.match}%)` : ''}`);
      return;
    }
    const [ref, status] = args;
    const fields = Object.fromEntries(['company', 'position', 'url', 'source', 'note'].map((k) => [k, flag(`--${k}`)]));
    if (flag('--match') != null) fields.match = Number(flag('--match'));
    const app = tracker.track(data, ref, status, fields, localDate(loadConfig().timezone));
    tracker.save(data);
    console.log(`${app.company} — ${app.position}: ${app.status}`);
  },

  dashboard() {
    const config = loadConfig();
    const html = renderDashboard(buildModel({ leadsDir: paths.leads, applicationsFile: paths.applications, today: localDate(config.timezone), minMatch: config.documents?.min_match ?? 70 }));
    const local = join(paths.data, 'dashboard.html');
    mkdirSync(paths.data, { recursive: true });
    writeFileSync(local, html);
    console.log(local);
    const out = outputDir(config);
    if (out !== paths.data) {
      mkdirSync(out, { recursive: true });
      writeFileSync(join(out, 'dashboard.html'), html);
      console.log(join(out, 'dashboard.html'));
    }
  },

  doctor() {
    const checks = [];
    const check = (name, fn) => {
      try { checks.push([true, name, fn() ?? '']); } catch (e) { checks.push([false, name, e.message.split('\n').join(' ')]); }
    };
    check('Node 20.18+', () => {
      const [major, minor] = process.versions.node.split('.').map(Number);
      if (major < 20 || (major === 20 && minor < 18)) throw new Error(`found ${process.versions.node}`);
      return process.versions.node;
    });
    let config;
    check('config.yaml', () => { config = loadConfig(); return 'valid'; });
    check('profile/cv.json (master CV)', () => { if (!existsSync(paths.cv)) throw new Error('missing — run /setup'); });
    check('profile/work-log.md (optional evidence)', () => (existsSync(paths.workLog) ? 'found' : 'not found (CVs will use cv.json only)'));
    check('opencli', () => execFileSync('opencli', ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim());
    check('Chrome extension (Browser Bridge)', () => {
      const out = execFileSync('opencli', ['doctor'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      if (!/Extension: connected/.test(out)) throw new Error('not connected — install the OpenCLI extension in Chrome and keep Chrome open');
      return 'connected';
    });
    if (config) {
      check('boards', () => {
        const unknown = Object.keys(config.sources).filter((k) => config.sources[k]?.enabled && !SOURCES[k]);
        if (unknown.length) throw new Error(`no module for: ${unknown.join(', ')}`);
        return Object.keys(config.sources).filter((k) => config.sources[k]?.enabled).join(', ');
      });
      check('delivery folder', () => outputDir(config));
    }
    for (const [ok, name, detail] of checks) console.log(`${ok ? '✓' : '✗'} ${name}${detail ? `: ${detail}` : ''}`);
    if (checks.some(([ok]) => !ok)) process.exitCode = 1;
  },
};

async function main() {
  if (!cmd || ['help', '--help', '-h'].includes(cmd)) {
    const topic = cmd ? args[0] : undefined;
    if (topic && !USAGE[topic]) throw new Error(`No command "${topic}". Run: jobhunt help`);
    return console.log(helpText(topic));
  }
  if (cmd === '--version' || cmd === '-v') {
    return console.log(readJson(new URL('../package.json', import.meta.url)).version);
  }
  if (!commands[cmd]) {
    console.error(`Unknown command "${cmd}".\n\n${helpText()}`);
    process.exit(1);
  }
  if (args.includes('--help') || args.includes('-h')) return console.log(helpText(cmd));
  await commands[cmd]();
}

// Run only when executed directly, so tests can import USAGE and helpText.
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  try {
    await main();
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exit(1);
  }
}
