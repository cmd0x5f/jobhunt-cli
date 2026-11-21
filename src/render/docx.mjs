// Renders tailored CVs, cover letters and Upwork proposals as editable Word documents.
//
// Layout is one column with standard headings and real text (no tables, text boxes or images), so
// applicant-tracking systems parse it and it stays easy to edit in Pages, Word or Google Docs.
//
// documents.json: { "cvs": [ { "filename": "Acme - Frontend Developer", "cv": { ...profile/cv.json shape },
//   "cover": { "subject", "salutation", "opening", "bullets": [], "body": [], "closing" } } ] }
// "cover" is optional. With "kind": "proposal" it is written as "<filename> - Upwork Proposal.docx":
// body text only, no header or contact details, because Upwork bans sharing contact info before a contract.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AlignmentType, BorderStyle, Document, ExternalHyperlink, LevelFormat, Packer, Paragraph, TextRun } from 'docx';

const FONT = 'Arial'; // on every Mac, iPhone and Windows PC (Calibri isn't on Apple devices)
const ACCENT = '1F3A5F';
const PAGES = { A4: { width: 11906, height: 16838 }, Letter: { width: 12240, height: 15840 } }; // DXA
const MARGIN = 1000;

const text = (t, opts = {}) => new TextRun({ text: t, font: FONT, size: 20, ...opts });

const sectionHeading = (title) => new Paragraph({
  spacing: { before: 220, after: 80 },
  border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: ACCENT, space: 2 } },
  children: [text(title.toUpperCase(), { bold: true, size: 22, color: ACCENT, characterSpacing: 20 })],
});

const bullet = (t, after = 40, size = 20) => new Paragraph({ numbering: { reference: 'bullets', level: 0 }, spacing: { after }, children: [text(t, { size })] });

function contactLine(contact = {}, location = '') {
  const parts = [];
  const push = (run) => {
    if (parts.length) parts.push(text('  ·  ', { color: '777777' }));
    parts.push(run);
  };
  if (location) push(text(location, { color: '333333' }));
  if (contact.email) push(new ExternalHyperlink({ link: `mailto:${contact.email}`, children: [text(contact.email, { color: '333333' })] }));
  if (contact.phone) push(text(contact.phone, { color: '333333' }));
  for (const key of ['linkedin', 'github', 'portfolio']) {
    const url = contact[key];
    if (url) push(new ExternalHyperlink({ link: url.startsWith('http') ? url : `https://${url}`, children: [text(url.replace(/^https?:\/\/(www\.)?/, ''), { color: '333333' })] }));
  }
  return parts;
}

export function cvDocument(cv, pageSize = 'A4') {
  const children = [
    new Paragraph({ spacing: { after: 20 }, children: [text(cv.name, { bold: true, size: 40, color: ACCENT })] }),
    new Paragraph({ spacing: { after: 30 }, children: [text(cv.headline || '', { bold: true, size: 22 })] }),
    new Paragraph({ spacing: { after: 60 }, children: contactLine(cv.contact, cv.location) }),
  ];
  if (cv.summary) children.push(sectionHeading('Summary'), new Paragraph({ spacing: { after: 40 }, children: [text(cv.summary)] }));
  if (cv.experience?.length) {
    children.push(sectionHeading('Experience'));
    for (const job of cv.experience) {
      // Dates inline rather than on a right tab stop: tab stops render differently in Pages,
      // Word and Google Docs; inline text looks the same everywhere.
      const meta = [[job.note, job.location].filter(Boolean).join(' · '), job.dates].filter(Boolean).join('  |  ');
      children.push(new Paragraph({
        spacing: { before: 100, after: 40 },
        keepNext: true,
        children: [text(`${job.role} — ${job.company}`, { bold: true }), text(meta ? `   ${meta}` : '', { color: '555555' })],
      }));
      for (const b of job.bullets || []) children.push(bullet(b));
    }
  }
  if (cv.skills?.length) {
    children.push(sectionHeading('Skills'));
    for (const s of cv.skills) children.push(new Paragraph({ spacing: { after: 40 }, children: [text(`${s.label}: `, { bold: true }), text(s.items)] }));
  }
  if (cv.education?.length) {
    children.push(sectionHeading('Education'));
    for (const e of cv.education) {
      children.push(new Paragraph({
        spacing: { before: 60, after: 20 },
        children: [text(`${e.degree} — ${e.school}`, { bold: true }), text(e.dates ? `   ${e.dates}` : '', { color: '555555' })],
      }));
      if (e.note) children.push(new Paragraph({ children: [text(e.note)] }));
    }
  }
  return wordDoc(cv.name, `${cv.name} — CV`, children, pageSize);
}

// The text arrives already written and fact-checked; this only lays it out.
export function coverDocument(cv, cover, date, pageSize = 'A4') {
  const para = (t, after = 160) => new Paragraph({ spacing: { after }, children: [text(t, { size: 22 })] });
  const proposal = cover.kind === 'proposal';
  const children = proposal ? [] : [
    new Paragraph({ spacing: { after: 20 }, children: [text(cv.name, { bold: true, size: 40, color: ACCENT })] }),
    new Paragraph({ spacing: { after: 60 }, border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: ACCENT, space: 4 } }, children: contactLine(cv.contact, cv.location) }),
    new Paragraph({ spacing: { before: 240, after: 200 }, children: [text(date, { size: 22, color: '555555' })] }),
    new Paragraph({ spacing: { after: 200 }, children: [text(cover.subject, { bold: true, size: 22 })] }),
  ];
  children.push(
    para(cover.salutation),
    para(cover.opening),
    ...(cover.bullets || []).map((t, i, all) => bullet(t, i === all.length - 1 ? 200 : 60, 22)),
    ...(cover.body || []).map((t) => para(t)),
    para(cover.closing || 'Kind regards,', 60),
    para(proposal ? cv.name.split(' ')[0] : cv.name, 0),
  );
  return wordDoc(cv.name, `${cv.name} — ${proposal ? 'Proposal' : 'Cover Letter'}`, children, pageSize);
}

function wordDoc(creator, title, children, pageSize) {
  const size = PAGES[pageSize];
  if (!size) throw new Error(`documents.page_size must be A4 or Letter, not "${pageSize}"`);
  return new Document({
    creator,
    title,
    styles: { default: { document: { run: { font: FONT, size: 20 } } } },
    numbering: {
      config: [{
        reference: 'bullets',
        levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 360, hanging: 240 } } } }],
      }],
    },
    sections: [{ properties: { page: { size, margin: { top: 900, bottom: 900, left: MARGIN, right: MARGIN } } }, children }],
  });
}

// "Acme Corp. / Frontend Dev (React)" → a file name that works on macOS, Windows, iCloud and iOS.
export const safeName = (s) => s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120);

/** Writes every CV (and cover letter / proposal) in `documents` to `outDir`. Returns the written paths. */
export async function renderDocuments(documents, outDir, { pageSize = 'A4', timezone = 'UTC' } = {}) {
  mkdirSync(outDir, { recursive: true });
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: timezone });
  const written = [];
  for (const { filename, cv, cover } of documents.cvs) {
    const cvPath = join(outDir, `${safeName(filename)}.docx`);
    writeFileSync(cvPath, await Packer.toBuffer(cvDocument(cv, pageSize)));
    written.push(cvPath);
    if (cover) {
      const coverPath = join(outDir, `${safeName(filename)} - ${cover.kind === 'proposal' ? 'Upwork Proposal' : 'Cover Letter'}.docx`);
      writeFileSync(coverPath, await Packer.toBuffer(coverDocument(cv, cover, date, pageSize)));
      written.push(coverPath);
    }
  }
  return written;
}
