---
description: The daily job hunt — scrape fresh postings, shortlist and score them, tailor documents for the best, deliver the spreadsheet.
---

# /hunt

Run the whole daily job hunt. It is safe to run on a schedule (see README: "Run it every morning").
Read `config.yaml` once at the start; every setting below comes from it. Dates are in `config.timezone`
(call the day's date YYYY-MM-DD).

## 1. Check the setup

Run `node src/cli.mjs doctor`. If the Chrome extension is not connected, run `open -a "Google Chrome"`
(macOS) and poll `opencli doctor` for up to ~30 seconds. If anything else fails (no config, no profile, no
opencli), stop and tell the user the exact fix `doctor` printed.

## 2. Scrape

Run `node src/cli.mjs scrape` as a **background** command (it takes 5-15 minutes, longer than the foreground
limit) and wait for it. It prints the raw file's path (`data/leads/raw-YYYY-MM-DD.json`) and, on stderr, a
status per board. The file has `sources` (per board: ok, found, error, detailsError), `counts`, and `jobs`
(key, source, title, company, location, setup, type, salary, postedAt, posted, url, description, alsoOn; Upwork
jobs also carry `upwork`, and JobStreet jobs `salaryHidden`: the figure behind a salary the employer hid). It holds only postings from the last `max_age_days` days that weren't reported on
earlier days.

A board failure is normal. If one fails, retry just that board once:
`node src/cli.mjs scrape --only <board>`. That writes `raw-YYYY-MM-DD-<board>.json`; merge its jobs into the
day's main file (dedupe by `key`), and append its `seenAgain` keys to the main file's `seenAgain`, before continuing. If it fails again, carry on without it and say so.

## 3. Shortlist

The raw file can hold 150+ postings, so first print a compact list with a one-off script (index, source,
title, company, location, setup) and shortlist from that; read the full descriptions of the shortlisted jobs
only. Keep roles that match `search.roles` and are open to the user: in `search.location`, or remote roles that
hire from `search.remote_country`. Skip clearly unsuitable ones: far more seniority than the profile shows,
a different discipline, other-country-only, onsite far from `search.location`.

Aim for `leads.min` to `leads.max` leads, fewer if that's all there is. Upwork (if enabled) adds up to
`leads.upwork_max` gigs on top: keep gigs the user could do alongside a day job; skip ones restricted to other
countries, tiny one-off tasks, and anything scam-like (asks for payment, off-platform contact, crypto
"testing"). Prefer `upwork.paymentVerified` clients; if you keep an unverified one, say so in its summary.
Indeed rows are listing cards only: say "Card only:" in the summary and keep requirements to what's visible.

## 4. Score

Write `data/leads/scored-YYYY-MM-DD.json`: `{"runDate", "notes": [...], "jobs": [...]}`, one entry per lead:
- `key`, `position`, `company`, `location`, `source`, `url` (from the raw file)
- `setup`: exactly WFH, Hybrid or Onsite; `type`: exactly Full-time, Part-time or Contract (Upwork hourly gigs
  under 30 hrs/week or with no stated workload are Part-time)
- `salary`: normalised to `scoring.currency` per month with the original in brackets, or "Not listed". When
  `salary` is blank but `salaryHidden` is set, write "Not listed (hidden: <salaryHidden>)" and score it as "Not listed"
- `posted`: "Today", "2 days ago", ...
- `summary`: 1-2 sentences in your own words; `requirements`: short semicolon list of must-haves
- `match`: 0-100 from `scoring.weights` (stack overlap, seniority fit for the profile's years, domain fit with
  `scoring.domains`, setup preference in the order of `search.setups`, salary vs `scoring.salary_target`;
  "Not listed" earns half the salary points)
- `cv`: a ready-to-paste 3-sentence CV summary for this role, then "Highlight:" with the 2-3 achievements that
  fit it best, all from the fact sources
- `fit_notes`: "Strengths: ...; Gaps: ...; ATS coverage: n%" (step 5 fills the coverage for leads that get
  documents; others say "ATS coverage: not checked")
- `notes` (file level): postings scraped vs kept, each board's status and any errors, the rubric.

## 5. Tailor documents

For every lead with `match` ≥ `documents.min_match`, follow `.claude/skills/tailor/SKILL.md`. Render them all
into one `data/leads/documents-YYYY-MM-DD.json`; files land in `<delivery.folder>/CVs/YYYY-MM-DD/`.

## 6. Build the spreadsheet and dashboard

`node src/cli.mjs sheet data/leads/scored-YYYY-MM-DD.json` writes `<delivery.folder>/job-leads-YYYY-MM-DD.xlsx`.
Then `node src/cli.mjs dashboard` refreshes the dashboard.

## 7. Deliver

If you can send the user a file (for example a SendUserFile tool), send the spreadsheet with a caption like
"14 fresh leads, top match: <Position> at <Company> (86%) · 6 tailored CVs". Add one line for any board that
failed. If nothing suitable was found, send a short message instead of an empty file. Without such a tool, end
with the same summary as text.

## 8. Remember what was reviewed

Only after delivery succeeded: `node src/cli.mjs mark-seen data/leads/raw-YYYY-MM-DD.json`, so tomorrow only
shows new postings.
