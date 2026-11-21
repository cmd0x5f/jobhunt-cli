---
description: First-time setup — build your profile from your CV, write config.yaml, test the job boards and schedule the daily hunt.
argument-hint: [path to your CV (PDF or Word), or nothing]
---

# /setup

Set the user up so `/hunt` can run every morning. Work through these steps in order, skipping any that are
already done (re-running `/setup` is safe: never overwrite `profile/` or `config.yaml` without asking).
Keep questions short and few; propose sensible defaults the user can accept.

## 1. Prerequisites

Run `npm install` if `node_modules/` is missing, then `node src/cli.mjs doctor`. Fix what it reports, in the
user's words:
- **opencli missing** → `npm install -g @jackwener/opencli`
- **Chrome extension not connected** → install "OpenCLI" from the Chrome Web Store
  (https://chromewebstore.google.com/detail/opencli/ildkmabpimmkaediidaifkhjpohdnifk), keep Chrome open,
  run `opencli doctor`.

## 2. Profile (`profile/cv.json`)

Source: $ARGUMENTS if it is a file, otherwise ask for their CV (a PDF or Word path, or pasted text). Build
`profile/cv.json` in exactly the shape of `examples/profile/cv.json`. Rules:
- Copy facts only from what the user gave you. Never invent or upgrade anything.
- Date ranges with a plain hyphen ("Mar 2022 - Present"); leave unknown fields as empty strings.
- Drop generic sections (objective, interests, references) and full street addresses: a city is enough.
- Then list what would make the CV stronger and ask for it: missing months, links, a number per role, gaps
  between jobs. Write every answer into the profile straight away.

## 3. Work log (`profile/work-log.md`, optional but valuable)

A longer, private evidence file the tailoring step may draw on: projects, numbers, tools, and what is still in
progress. Offer to build it from what the user tells you, or from their own git history if their work is on
this machine (`git log --author=<their email> --all` in each repo they name). Use themes, each with the facts,
2-3 ready CV bullets and keywords, and end with a **Don't claim** section listing things that must never be
claimed (in-progress work as shipped, titles they didn't hold, tools they only touched). See CLAUDE.md rule 1.

## 4. Search settings (`config.yaml`)

Start from `config.example.yaml`. Ask, offering defaults from their CV: target roles; city or region; remote,
hybrid or onsite preference; time zone; which boards (see the table in README.md, and which country site:
JobStreet ph/my/sg/id, Indeed country subdomain); 3-6 search keywords per board; salary target and currency;
domains they'd score as a good fit; where finished files should go (a synced folder like iCloud Drive or Google
Drive lets them read the files on their phone). Write `config.yaml`, then run `doctor` until it is clean.

## 5. Board sign-ins and a test run

LinkedIn and Upwork need the user signed in in the same Chrome. Then test each enabled board:
`node src/cli.mjs scrape --only <board>` (writes `data/leads/raw-YYYY-MM-DD-<board>.json`; delete these test
files afterwards). Report what each returned; a board that fails twice can be turned off in `config.yaml`.

## 6. Run it every morning

Offer to schedule `/hunt`. If a scheduled-task tool is available (e.g. in the Claude desktop app), create a daily
task in this folder at a time they choose, with the prompt `/hunt`. Otherwise tell them how: in the Claude
desktop app open **Scheduled** → new task → this folder → prompt `/hunt`. Remind them it runs only while the
computer is awake with Chrome open, and that the first run is a good moment to watch.

Finish with a short summary of what was created and the one next step.
