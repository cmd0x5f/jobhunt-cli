import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import ExcelJS from 'exceljs';
import { checkCover, checkCv, checkProposal, docxText } from '../src/render/check.mjs';
import { renderDocuments, safeName } from '../src/render/docx.mjs';
import { writeSheet } from '../src/render/sheet.mjs';

const profile = JSON.parse(readFileSync(new URL('../examples/profile/cv.json', import.meta.url), 'utf8'));
const dir = mkdtempSync(join(tmpdir(), 'jobhunt-test-'));
after(() => rmSync(dir, { recursive: true, force: true }));

const words = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const letter = { subject: 'Frontend Engineer (Acme): React engineer', salutation: 'Dear Acme hiring team,', opening: words(80), bullets: [words(40), words(40)], body: [words(60)], closing: 'Kind regards,' };
const proposal = { kind: 'proposal', salutation: 'Hi,', opening: words(60), bullets: [words(30)], body: [words(40)], closing: 'Thanks,' };

test('renders a CV and cover letter that pass the ATS checks', async () => {
  const [cvFile, coverFile] = await renderDocuments({ cvs: [{ filename: 'Acme / Frontend: Engineer', cv: profile, cover: letter }] }, dir, { timezone: 'Asia/Manila' });
  assert.match(cvFile, /Acme - Frontend- Engineer\.docx$/);
  const cvText = await docxText(cvFile);
  const cv = checkCv(cvText, profile, ['React', 'TypeScript', 'GraphQL']);
  assert.equal(cv.ok, true, JSON.stringify(cv));
  assert.equal(cv.coverage_pct, 67);
  assert.deepEqual(cv.terms_missing, ['GraphQL']);
  assert.match(cvText, /Mar 2022 - Present/);
  const cover = checkCover(await docxText(coverFile), profile);
  assert.equal(cover.ok, true, JSON.stringify(cover));
});

test('Letter page size and an Upwork proposal without contact details', async () => {
  const files = await renderDocuments({ cvs: [{ filename: 'Upwork - Gig', cv: profile, cover: proposal }] }, dir, { pageSize: 'Letter' });
  assert.match(files[1], /Upwork Proposal\.docx$/);
  const result = checkProposal(await docxText(files[1]), profile);
  assert.equal(result.ok, true, JSON.stringify(result));
  await assert.rejects(renderDocuments({ cvs: [{ filename: 'x', cv: profile }] }, dir, { pageSize: 'A5' }), /A4 or Letter/);
});

test('checks catch the failures they exist for', () => {
  const cvText = `${profile.name}\n${profile.contact.email} · ${profile.contact.phone}\nSUMMARY\nx\nEXPERIENCE\nDev   2016 – 2017\nSKILLS\nx\nEDUCATION\ny`;
  assert.deepEqual(checkCv(cvText, profile).unicode_date_dashes, ['2016 –']);
  assert.equal(checkCv(cvText.replace('–', '-').replace('SKILLS', 'EDUCATION'), profile).sections_in_order, false);
  assert.equal(checkCv(cvText.replace('–', '-').replace(profile.contact.phone, ''), profile).ok, false);
  assert.equal(checkCover(`${profile.name}\n${words(250)} — oops`, profile).ok, false);
  assert.deepEqual(checkProposal(`${words(150)} ${profile.contact.email}`, profile).contact_leaked, [profile.contact.email]);
});

test('spreadsheet is sorted by match with links and a notes sheet', async () => {
  const file = join(dir, 'leads.xlsx');
  const n = await writeSheet({ runDate: '2026-11-21', notes: ['2 kept'], jobs: [
    { position: 'B', match: 60, setup: 'Onsite', url: 'https://x/b', source: 'Indeed' },
    { position: 'A', match: 88, setup: 'WFH', url: 'https://x/a', source: 'JobStreet', fit_notes: 'Strengths: React' },
  ] }, file);
  assert.equal(n, 2);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.getWorksheet('Jobs');
  assert.equal(ws.getRow(2).getCell(1).value, 'A');
  assert.equal(ws.getRow(2).getCell(11).value, 'Strengths: React');
  assert.equal(ws.getRow(2).getCell(13).value.hyperlink, 'https://x/a');
  assert.equal(wb.getWorksheet('Notes').getRow(2).getCell(1).value, '2 kept');
});

test('safeName makes names that work on every OS', () => {
  assert.equal(safeName('Acme Corp. / Frontend: "Dev" <React>?'), 'Acme Corp. - Frontend- -Dev- -React-');
});

test('Upwork CVs must carry the name but no contact details', () => {
  const head = `${profile.name}\nQuezon City\nSUMMARY\nx\nEXPERIENCE\nDev   2016 - 2017\nSKILLS\nx\nEDUCATION\ny`;
  assert.equal(checkCv(head, profile, [], { upwork: true }).ok, true);
  const leaked = checkCv(`${head}\n${profile.contact.email} · linkedin.com/in/alex-rivera-example`, profile, [], { upwork: true });
  assert.equal(leaked.ok, false);
  assert.deepEqual(leaked.contact_leaked, [profile.contact.email, profile.contact.linkedin]);
});
