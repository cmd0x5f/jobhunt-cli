// ATS-style checks on a rendered Word file, modelled on ai-job-search's tools/verify_pdf.py.
// Reads the document's own text (what an applicant-tracking system parses), so it works on any OS.
//
//   CV:       name, email and phone as literal text (Upwork CVs: name only, and NO contact details);
//             sections in reading order; no Unicode dash next
//             to a year (Workday-style parsers silently drop those dates); coverage of the posting's terms.
//   Cover:    name, email and phone as text; 200-350 words; no em-dashes.
//   Proposal: NO email or phone (Upwork bans contact details before a contract); 100-250 words; no em-dashes.

import { readFileSync } from 'node:fs';
import JSZip from 'jszip';

const UNICODE_DASH = '‐‑‒–—―−';
const DATE_DASH = new RegExp(`(\\d{4}|Present)\\s*[${UNICODE_DASH}]|[${UNICODE_DASH}]\\s*(\\d{4}|Present)`, 'g');
export const SECTIONS = ['SUMMARY', 'EXPERIENCE', 'SKILLS', 'EDUCATION'];

const decode = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Plain text of a .docx, one line per paragraph. */
export async function docxText(file) {
  const zip = await JSZip.loadAsync(readFileSync(file));
  const xml = await zip.file('word/document.xml').async('string');
  return xml.split('</w:p>').map((p) => decode(
    p.replace(/<w:tab\/>/g, '\t').replace(/<w:br\/>/g, '\n').match(/<w:t(?:\s[^>]*)?>[^<]*<\/w:t>|\t|\n/g)?.map((t) => t.replace(/<[^>]+>/g, '')).join('') ?? '',
  )).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const fold = (s) => s.normalize('NFC').toLowerCase().replace(new RegExp(`[${UNICODE_DASH}]`, 'g'), '-').replace(/[‘’]/g, "'").replace(/\s+/g, ' ');
const missingIdentity = (text, profile) => [profile.name, profile.contact?.email, profile.contact?.phone].filter((v) => v && !text.includes(v));

export function checkCv(text, profile, terms = [], { upwork = false } = {}) {
  const lines = text.split('\n').map((l) => l.trim());
  const positions = SECTIONS.map((h) => lines.indexOf(h));
  const folded = fold(text);
  const found = terms.filter((t) => folded.includes(fold(t)));
  const result = {
    missing_identity: upwork ? [profile.name].filter((v) => v && !text.includes(v)) : missingIdentity(text, profile),
    ...(upwork ? { contact_leaked: contactIn(text, profile) } : {}),
    sections_in_order: !positions.includes(-1) && positions.every((p, i) => i === 0 || p > positions[i - 1]),
    unicode_date_dashes: [...text.matchAll(DATE_DASH)].map((m) => m[0]),
    terms_found: found,
    terms_missing: terms.filter((t) => !found.includes(t)),
    coverage_pct: terms.length ? Math.round((100 * found.length) / terms.length) : null,
  };
  result.ok = !result.missing_identity.length && !result.contact_leaked?.length && result.sections_in_order && !result.unicode_date_dashes.length;
  return result;
}

// Upwork bans contact details before a contract, in proposals and in attached files alike.
const contactIn = (text, profile) => Object.values(profile.contact ?? {}).filter((v) => v && text.includes(v.replace(/^https?:\/\/(www\.)?/, '')));

export function checkCover(text, profile) {
  const header = [profile.name, profile.contact?.email, profile.contact?.phone].filter(Boolean);
  const body = text.split('\n').filter((l) => !header.some((h) => l.includes(h))).join(' ');
  const result = { missing_identity: missingIdentity(text, profile), body_words: body.split(/\s+/).filter(Boolean).length, em_dashes: (text.match(/—/g) ?? []).length };
  result.ok = !result.missing_identity.length && result.body_words >= 200 && result.body_words <= 350 && result.em_dashes === 0;
  return result;
}

export function checkProposal(text, profile) {
  const leaked = contactIn(text, profile);
  const result = { contact_leaked: leaked, words: text.split(/\s+/).filter(Boolean).length, em_dashes: (text.match(/—/g) ?? []).length };
  result.ok = !leaked.length && result.words >= 100 && result.words <= 250 && result.em_dashes === 0;
  return result;
}
