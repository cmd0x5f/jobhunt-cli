---
description: Record what happened with an application (applied, interview, offer, rejected, ...) or list them.
argument-hint: <company, URL or key> <status> [note]   (or nothing, to list)
---

# /track

The user said: $ARGUMENTS

- Nothing given: run `node src/cli.mjs track --list` and summarize the open applications by status, plus any
  that have been `applied` for 10+ days with no update (good candidates for a short follow-up the user sends
  themselves; offer to draft one from facts in their profile and the posting, never send it).
- Otherwise map the words to one status: drafted, applied, screening, interview, offer, accepted, rejected,
  withdrawn, ghosted ("got an interview" → interview, "they said no" → rejected, "no reply for weeks" → ghosted).
  Run `node src/cli.mjs track "<company, URL or key>" <status> --note "<anything worth remembering>"`.
  If it isn't tracked yet, look for it in `data/leads/scored-*.json` to fill `--company`, `--position`, `--url`,
  `--source` and `--match`.
- If the CLI says the name matches several applications, show them and ask which one.
- For `interview`: offer interview prep from the posting, the documents that were sent, and the user's profile.
- Then run `node src/cli.mjs dashboard` so the dashboard reflects the change.
