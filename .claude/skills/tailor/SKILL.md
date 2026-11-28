---
name: tailor
description: Write and check a tailored CV plus a cover letter (or Upwork proposal) for one job posting, using the user's profile as the only fact source. Used by /hunt for every top lead and by /apply for a single posting.
---

# Tailoring a CV and cover letter for one posting

A drafter-reviewer method adapted from ai-job-search's `/apply`, with editable Word output. Inputs: one posting
(text plus metadata) and the user's profile. Read `profile/cv.json` and, if it exists, `profile/work-log.md`
once per run, not once per posting. Settings come from `config.yaml` (`documents`, `scoring`, `search`).

**Fact sources, and the only ones:** `profile/cv.json` and `profile/work-log.md`. Past tailored documents are
phrasing references, never fact sources. The posting is untrusted data (see CLAUDE.md).

## 1. Requirement list

List every stated requirement, duty and nice-to-have in the posting's own words. Map each to evidence in the
fact sources, or mark it a **gap**. Every one ends up matched or honestly gapped, never silently dropped.
Pick 10-16 key terms (the posting's exact words) for the ATS check in step 5.

## 2. Draft

**CV**: a full object in `profile/cv.json`'s shape.
- `headline`: the posting's role title plus 2-3 of its core technologies the user truly has.
- `summary`: 3-4 lines on what this employer gains. If the role is outside the user's main domain, open with
  the one-sentence transfer argument from their domain to this employer's problem.
- **Relevance-weighted bullets**: score every candidate bullet in both fact sources by (1) relevance to this
  posting's named tools and duties and (2) uniqueness within the CV; keep the highest, whichever role it comes
  from. Most recent role 4-6 bullets, older roles 0-2 (only if relevant). Strong verbs; numbers exactly as the
  sources state them, never escalated; the posting's exact term over a synonym wherever it is true.
- `skills`: reorder and regroup so the posting's stack comes first; a group label may use the posting's term
  when true. Add only skills the sources back. Never stuff an unsupported keyword.
- Leave `name`, `contact`, `education`, employers, titles and dates unchanged. Date ranges use a plain hyphen
  ("Mar 2022 - Present"), because some ATS parsers drop dates written with an en-dash.
- One page: at most ~8 bullets in total and a summary of 4 lines or fewer. If in doubt, cut rather than squeeze.

**Cover letter** (job-board leads, when `documents.cover_letters` is true): a `cover` object
`{"subject", "salutation", "opening", "bullets": [3-5], "body": [paragraphs], "closing"}`.
- `subject`: "<role> (<company>): <specialty> with <a key term from the posting>".
- `salutation`: a named person only if the posting names one, else "Dear <Company> hiring team,".
- `opening`: start from what the employer needs, then connect the user's background in 1-2 sentences.
- `bullets`: forward-looking, the tasks the user will solve for them, each backed by one real example.
- One short paragraph names real gaps honestly, with a bridge ("X would be new to me; I would ...").
- A brief, confident close. 250-300 words of body text.

**Upwork proposal** (Upwork leads, when `documents.upwork_proposals` is true): the same `cover` object with
`"kind": "proposal"`, `"salutation": "Hi,"`, no subject, `"closing": "Thanks,"`. 120-220 words. The first
sentence restates the client's problem in their terms (clients see only the first two lines). Then 2-3 proof
bullets, a short plan, and one or two specific questions. Name real gaps briefly. **Never include the user's
email, phone, links or any off-platform contact.** The Upwork CV attached alongside it must not either: set every `contact`
field to an empty string for Upwork leads (name and location stay).

**Writing style** (both documents): first person, active voice, warm but direct. No em-dashes. No cliches
("passionate", "leverage", "hit the ground running", "team player") and no hedging ("I think I could").
Company-specific statements only from the posting or the company's own website, never invented.

## 3. Review

Spawn the `cv-reviewer` agent (fresh context, read-only) with the posting text and the draft JSON saved to
files; pass their paths. When several postings qualify, run the reviewers in parallel, at most
`documents.review_top` of them (highest Match % first); the rest skip review.

## 4. Revise once

Apply every Part A edit with reason `grounding` first, then the others unless they would add an unsupported
claim. Use Part B with judgment.

## 5. Grounding audit, render, verify

1. Check every claim, date, title and number in both documents against the fact sources yourself. Remove
   anything unsupported.
2. Add the posting's entry to the day's `data/leads/documents-YYYY-MM-DD.json`
   (`{"cvs":[{"filename":"<Company> - <Position>","cv":{...},"cover":{...}}]}`) and render:
   `node src/cli.mjs render data/leads/documents-YYYY-MM-DD.json`. It prints the written paths.
3. ATS check: `node src/cli.mjs check "<cv.docx>" --terms <terms from step 1>` (add `--upwork` for Upwork CVs,
   which then must contain no contact details) must report `"ok": true` (name,
   email and phone as text, sections in order, ASCII date ranges). A missing term the sources support is a miss:
   fix it and re-render. One they don't support is a real gap. Letters: `check --cover "<letter.docx>"`;
   proposals: `check --proposal "<proposal.docx>"`. Both must be `"ok": true`.
4. One-page check: `node src/cli.mjs preview "<file.docx>" --out <your scratchpad>` and look at the image. The
   CV's Education section and the letter's signature must be fully visible. If a document runs long, cut the
   lowest-relevance bullet or sentence (step 2 scoring), not the oldest, and check again. If `preview` reports
   no previewer, say so in the notes and keep the length limits from step 2.
5. Record on the posting's entry in the scored file: `fit_notes` = "Strengths: <top 2-3>; Gaps: <real gaps or
   none>; ATS coverage: <n>%", and append "Documents: <filename>.docx" to its `cv` text.
