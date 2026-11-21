// The daily leads spreadsheet (.xlsx), sorted by Match %, readable on a phone (Files, Numbers, Excel).
//
// scored.json: { "runDate", "notes": [...], "jobs": [ { "key", "position", "company", "setup": "WFH|Hybrid|Onsite",
//   "type": "Full-time|Part-time|Contract", "salary", "location", "posted", "summary", "requirements",
//   "match": 86, "fit_notes", "cv", "url", "source" } ] }

import ExcelJS from 'exceljs';

export const COLUMNS = [
  ['Position', 'position', 28],
  ['Company', 'company', 22],
  ['Setup', 'setup', 10],
  ['Type', 'type', 12],
  ['Salary', 'salary', 20],
  ['Location', 'location', 20],
  ['Posted', 'posted', 13],
  ['Job summary', 'summary', 50],
  ['Requirements', 'requirements', 50],
  ['Match %', 'match', 9],
  ['Fit notes', 'fit_notes', 45],
  ['Curated CV', 'cv', 70],
  ['Source', 'url', 16],
];
const SETUP_FILL = { WFH: 'FFC6EFCE', Hybrid: 'FFBDD7EE', Onsite: 'FFD9D9D9' };
const TOP = { vertical: 'top', wrapText: true };

export async function writeSheet(scored, outFile) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Jobs', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = COLUMNS.map(([header, key, width]) => ({ header, key, width }));
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).alignment = TOP;

  const jobs = [...scored.jobs].sort((a, b) => (b.match ?? 0) - (a.match ?? 0));
  for (const job of jobs) {
    const row = ws.addRow(Object.fromEntries(COLUMNS.map(([, key]) => [key, job[key] ?? ''])));
    row.alignment = TOP;
    const setup = row.getCell('setup');
    if (SETUP_FILL[setup.value]) setup.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SETUP_FILL[setup.value] } };
    if (job.url) {
      row.getCell('url').value = { text: job.source ? `Open (${job.source})` : 'Open posting', hyperlink: job.url };
      row.getCell('url').font = { color: { argb: 'FF0563C1' }, underline: true };
    }
    row.getCell('setup').dataValidation = { type: 'list', allowBlank: true, formulae: ['"WFH,Hybrid,Onsite"'] };
    row.getCell('type').dataValidation = { type: 'list', allowBlank: true, formulae: ['"Full-time,Part-time,Contract"'] };
  }
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(ws.rowCount, 2), column: COLUMNS.length } };

  const notes = wb.addWorksheet('Notes');
  notes.getColumn(1).width = 110;
  notes.addRow([`Run date: ${scored.runDate ?? ''}`]).font = { bold: true };
  for (const line of scored.notes ?? []) notes.addRow([line]);
  notes.eachRow((r) => { r.alignment = TOP; });

  await wb.xlsx.writeFile(outFile);
  return jobs.length;
}
