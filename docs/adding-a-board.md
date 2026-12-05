# Adding a job board

Each board is one module in `src/sources/` that runs inside the user's own Chrome through opencli.

## The contract

```js
export function toJob(row, ctx) {}       // recommended: one raw row → a job (or null to drop it), no browser

export default {
  name: 'MyBoard',                       // shown in reports and the dashboard
  search(ctx) { return [/* jobs */] },   // required: fresh postings for every keyword
  fillDetails(jobs, ctx) {},             // optional: full descriptions, only for jobs that survived filtering
};
```

`ctx` holds `cfg` (this board's block from `config.yaml`, always with `keywords`), `maxAgeDays`, `cutoff` (a Date),
`tz`, `chars` (description length cap) and `ageDays(text)` (turns "3 days ago" or an ISO date into a number).

Each job is a plain object:

| Field | Example | Notes |
|---|---|---|
| `key` | `myboard:12345` | unique and stable: it is how "already seen" works |
| `source` | `MyBoard` | same as `name` |
| `id`, `title`, `company`, `location`, `url` | | |
| `setup` | `Remote`, `Hybrid`, `On-site` or `''` | |
| `type` | `Full time` | free text |
| `salary` | `PHP 80,000 - 120,000 per month` | as the board shows it |
| `postedAt` / `posted` | `2026-11-20T03:00:00Z` / `2d ago` | whichever the board gives |
| `description` | | plain text, cut to `ctx.chars` |

Throw an `Error` with a short, human message when the board fails (e.g. `Not signed in to MyBoard in Chrome`): the
run records it and carries on with the other boards.

## How to read a board

Use `src/browser.mjs`:

- `withSession(name, url, fn)` opens a background tab on the board and always closes it.
- `evalJson(name, js)` runs JavaScript in that tab; it must return a JSON string. Running `fetch()` from inside
  the tab calls the board's own API with the user's session, which is usually the most reliable route (see
  `kalibrr.mjs`). Reading the rendered page works too (see `jobstreet.mjs`, `upwork.mjs`, `indeed.mjs`).
- `opencli(['browser', 'wait', 'selector', '...', '--session', name])` waits for content.
- `sleep(ms)` between requests: be gentle, one user's normal browsing pace.

Never get around a CAPTCHA or human check, and read only what a signed-in user can see.

Keep the in-page JavaScript to *collecting* raw fields, and do the turning-into-a-job in an exported `toJob()`.
That part then runs without a browser, so it can be tested, and a board redesign usually only touches the
in-page selectors.

## Register it

1. Add it to `SOURCES` in `src/scrape.mjs` (order = priority when the same job is on several boards).
2. Add a commented block to `config.example.yaml` and a row to the README's board table.
3. Add a `toJob` test to `test/sources.test.mjs` with a fixture shaped like what the board returns (copy one
   real row, with names and ids changed). `npm test` checks that the job has every field above.
4. Test it live: `node src/cli.mjs scrape --only myboard`, then look at `data/leads/raw-YYYY-MM-DD-myboard.json`.
