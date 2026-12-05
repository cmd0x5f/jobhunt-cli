# jobhunt-cli

[![CI](https://github.com/cmd0x5f/jobhunt-cli/actions/workflows/ci.yml/badge.svg)](https://github.com/cmd0x5f/jobhunt-cli/actions/workflows/ci.yml)

**A job search that runs on your machine, every morning.** It reads job boards through *your own* logged-in
Chrome, shortlists and scores the fresh postings against your profile, writes a tailored CV and cover letter
for the best ones, and drops a spreadsheet (and a dashboard) in a folder you can open on your phone.

Built on [Claude Code](https://claude.com/claude-code) and [opencli](https://www.npmjs.com/package/@jackwener/opencli).
Inspired by [ai-job-search](https://github.com/ai-job-search-dev/ai-job-search), which covers the application
side brilliantly; jobhunt-cli adds the part before it: finding the jobs.

## Why

AI job-search assistants usually find postings with web search or plain HTTP fetches, and the big boards
(LinkedIn, JobStreet, Indeed, Upwork) block those. jobhunt-cli instead drives your own Chrome through the
opencli extension, so the boards see a normal signed-in user. Then Claude does the judgment work: which postings
are worth your time, how well each fits, and a CV and letter built **only** from facts in your profile.

## What a morning looks like

```
06:45  /hunt runs on a schedule
       ├─ scrape     JobStreet · Kalibrr · Indeed · LinkedIn · Upwork, last 3 days, skipping ones you've seen
       ├─ shortlist  10-20 leads that fit your roles, location and setup
       ├─ score      Match % from your rubric, salary normalised, setup and type labelled
       ├─ tailor     for each lead ≥ 70%: requirement list → draft → reviewer agent → revise → ATS + one-page check
       └─ deliver    job-leads-YYYY-MM-DD.xlsx, CVs/YYYY-MM-DD/*.docx and dashboard.html in your delivery folder
```

You apply yourself (nothing is ever submitted for you), then record it with `/track <company> applied`.

## Requirements

- [Claude Code](https://claude.com/claude-code) (the desktop app if you want the daily schedule)
- Node.js 20.18 or newer
- Google Chrome with the [OpenCLI extension](https://chromewebstore.google.com/detail/opencli/ildkmabpimmkaediidaifkhjpohdnifk), and `npm install -g @jackwener/opencli`
- Accounts on the boards that need a login (LinkedIn, Upwork), signed in in that Chrome

## Set up (about 15 minutes)

```bash
git clone <this repo> jobhunt-cli
cd jobhunt-cli
npm install
claude
```

Then, inside Claude Code:

```
/setup ~/Downloads/my-cv.pdf
```

`/setup` builds `profile/cv.json` from your CV, asks what would make it stronger, writes `config.yaml` (roles,
location, boards, keywords, salary target, delivery folder), tests each board, and offers to schedule `/hunt`
every morning. Check everything any time with `node src/cli.mjs doctor`.

## Commands

| In Claude Code | What it does |
|---|---|
| `/setup [cv file]` | First-time setup, safe to re-run |
| `/hunt` | The daily run: scrape, shortlist, score, tailor, deliver |
| `/apply <url or pasted posting>` | Tailor a CV and letter for one posting, with the reviewer pass |
| `/track [<company> <status>]` | Record applied / interview / offer / rejected, or list what's open and who to follow up |

The same engine is a plain CLI (`node src/cli.mjs <command>`): `doctor`, `scrape [--only <board>]`,
`mark-seen`, `lead <url>`, `render`, `sheet`, `check`, `preview`, `track`, `dashboard`. `node src/cli.mjs help`
lists them with their options, and `node src/cli.mjs <command> --help` shows one.

Postings you've been shown are remembered until they go `seen_days` (default 90) without appearing, so the seen-list stays
small. The same job on several boards is merged into one lead (its other links kept in `alsoOn`), but a company
hiring the same title in two different cities stays two leads.

## Job boards

| Board | Config key | Login needed | Notes |
|---|---|---|---|
| JobStreet | `jobstreet` | no | Sites `ph` (tested), `my`, `sg`, `id` (same site layout, not yet tested live) |
| Kalibrr | `kalibrr` | no | Philippines and Indonesia |
| Indeed | `indeed` | no | Any country subdomain. Search cards only: posting pages sit behind a human check this tool doesn't bypass |
| LinkedIn | `linkedin` | yes | Any location |
| Upwork | `upwork` | yes | Freelance / part-time gigs; produces proposals instead of cover letters |

Boards change their pages often. When one breaks, `/hunt` carries on with the others, and the dashboard shows
which board failed and since when. Adding a board is one file: see [docs/adding-a-board.md](docs/adding-a-board.md).

## The dashboard

`node src/cli.mjs dashboard` (also run by `/hunt`) writes `dashboard.html` to `data/` and your delivery folder:
today's top leads, your application pipeline and follow-ups, leads per day, and each board's health. One
self-contained file: no server, no tracking, works offline and on a phone. It warns you when the daily run
has stopped.

## Your data stays yours

`config.yaml`, `profile/` and `data/` are gitignored. Nothing is uploaded anywhere except what you send
yourself; the boards see your normal browser traffic.

**Honesty rules are built in.** Tailored documents may only use facts in `profile/cv.json` and the optional
`profile/work-log.md` (with its "Don't claim" list). A separate reviewer agent audits every claim before a CV is
rendered, and missing skills are reported as gaps, never stuffed in. Upwork proposals never include your
contact details (Upwork forbids that before a contract).

## Run it every morning

In the Claude desktop app: **Scheduled** → new task → choose this folder → prompt `/hunt` → daily at a time
before you wake up. It runs while your computer is awake with Chrome open; a missed run happens when you're
back. To stop permission prompts in unattended runs, you can allow the project's own commands in
`.claude/settings.local.json`:

```json
{ "permissions": { "allow": ["Bash(node src/cli.mjs:*)", "Bash(opencli doctor:*)"] } }
```

## Development

```bash
npm test        # node:test, no browser needed
```

Tests cover the config checks, dates, dedupe and seen-list, every board's row → job mapping (with fixtures shaped
like each board's data), the Word / spreadsheet output and ATS checks, the tracker, the dashboard and the CLI.
CI runs them on Linux, macOS and Windows with Node 20.18 and 22.

`src/sources/` (one file per board), `src/render/` (Word, spreadsheet, ATS checks), `src/dashboard/`,
`.claude/` (commands, the `tailor` skill and the `cv-reviewer` agent). Contributions welcome, especially new
boards and countries.

## License

MIT
