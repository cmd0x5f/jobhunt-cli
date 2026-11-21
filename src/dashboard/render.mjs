// Renders the dashboard model as one self-contained HTML file: no scripts from the internet, works offline,
// light and dark mode, readable on a phone. Posting text is third-party data, so every value is escaped and
// only http(s) links are kept.

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safeUrl = (u) => (/^https?:\/\//i.test(u ?? '') ? esc(u) : null);
const link = (u, label) => (safeUrl(u) ? `<a href="${safeUrl(u)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>` : esc(label));
const shortDate = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

function delta(now, prev, ranThisWeek) {
  if (!ranThisWeek) return '<span class="down">no runs in the last 7 days</span>';
  if (!prev && !now) return '<span class="muted">no data the week before</span>';
  if (!prev) return '<span class="muted">nothing the week before</span>';
  const pct = Math.round(((now - prev) / prev) * 100);
  return `<span class="${pct >= 0 ? 'up' : 'down'}">${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct)}%</span> <span class="muted">vs previous 7 days (${prev})</span>`;
}

const kpi = (label, value, detail) => `<div class="card kpi"><div class="kpi-label">${label}</div><div class="kpi-value">${value}</div><div class="kpi-detail">${detail}</div></div>`;

function chart(days, today, minMatch) {
  if (!days.length) return '<p class="empty">No daily runs in the last 30 days yet.</p>';
  const slots = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(Date.parse(`${today}T00:00:00Z`) - (29 - i) * 86_400_000).toISOString().slice(0, 10);
    return days.find((x) => x.date === d) ?? { date: d, shortlisted: 0, strong: 0, missing: true };
  });
  const max = Math.max(5, ...slots.map((s) => s.shortlisted));
  const W = 720, H = 180, pad = 24, bw = (W - pad) / 30;
  const y = (v) => H - pad - ((H - pad * 1.5) * v) / max;
  const bars = slots.map((s, i) => {
    const x = pad + i * bw + 2;
    const label = s.missing ? `${shortDate(s.date)}: no run` : `${shortDate(s.date)}: ${s.shortlisted} shortlisted, ${s.strong} at ${minMatch}%+`;
    return `<g><title>${esc(label)}</title>
      <rect x="${x}" y="${y(s.shortlisted)}" width="${bw - 4}" height="${H - pad - y(s.shortlisted)}" class="bar-all"/>
      <rect x="${x}" y="${y(s.strong)}" width="${bw - 4}" height="${H - pad - y(s.strong)}" class="bar-strong"/>
      ${i % 5 === 4 || i === 29 ? `<text x="${x + (bw - 4) / 2}" y="${H - 6}" class="axis" text-anchor="middle">${esc(shortDate(s.date))}</text>` : ''}</g>`;
  }).join('');
  const total = days.reduce((a, d) => a + d.shortlisted, 0), strong = days.reduce((a, d) => a + d.strong, 0);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`Last 30 days: ${total} leads shortlisted, ${strong} of them at ${minMatch}% or more`)}">
    <line x1="${pad}" x2="${W}" y1="${H - pad}" y2="${H - pad}" class="gridline"/>
    <text x="0" y="${y(max) + 4}" class="axis">${max}</text><text x="0" y="${H - pad + 4}" class="axis">0</text>
    ${bars}</svg>
    <div class="legend"><span><i class="sw strong"></i>${minMatch}%+ match</span><span><i class="sw all"></i>other shortlisted</span></div>`;
}

function leadsTable(model) {
  if (!model.latest) return '<p class="empty">No hunts yet. Run <code>/hunt</code> in Claude Code, or wait for the morning run.</p>';
  const rows = model.topLeads.slice(0, 12).map((j) => `<tr>
    <td class="num" data-label="Match"><span class="match ${j.match >= model.minMatch ? 'strong' : ''}">${esc(j.match ?? '–')}%</span></td>
    <td data-label="Role"><div class="strong-text">${link(j.url, j.position)}</div><div class="muted">${esc(j.company)}</div>${j.fit_notes ? `<div class="note">${esc(j.fit_notes)}</div>` : ''}</td>
    <td data-label="Setup">${esc(j.setup)} <span class="muted">${esc(j.type)}</span></td>
    <td data-label="Salary">${esc(j.salary)}</td>
    <td data-label="Board">${esc(j.source)} <span class="muted">${esc(j.posted)}</span></td></tr>`).join('');
  return `<div class="table-wrap"><table><thead><tr><th class="num">Match</th><th>Role</th><th>Setup</th><th>Salary</th><th>Board</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${model.topLeads.length > 12 ? `<p class="muted">${model.topLeads.length - 12} more in the spreadsheet.</p>` : ''}`;
}

function pipeline(model) {
  const order = ['drafted', 'applied', 'screening', 'interview', 'offer', 'accepted', 'rejected', 'withdrawn', 'ghosted'];
  const max = Math.max(1, ...order.map((s) => model.pipeline[s] ?? 0));
  const rows = order.filter((s) => model.pipeline[s] || ['drafted', 'applied', 'interview', 'offer'].includes(s)).map((s) => `
    <div class="pipe-row"><span class="pipe-label">${s}</span><span class="pipe-track"><span class="pipe-bar status-${s}" style="width:${(100 * (model.pipeline[s] ?? 0)) / max}%"></span></span><span class="num">${model.pipeline[s] ?? 0}</span></div>`).join('');
  const follow = model.followUps.length
    ? `<h3>Follow up</h3><ul class="plain">${model.followUps.map((a) => `<li>${link(a.url, `${a.company} — ${a.position}`)} <span class="muted">applied ${a.waitingDays} days ago, no news</span></li>`).join('')}</ul>`
    : '';
  const empty = model.applications.length ? '' : '<p class="empty">Nothing tracked yet. When you apply: <code>/track &lt;company&gt; applied</code>.</p>';
  return `${rows}${empty}${follow}`;
}

function boards(model) {
  if (!model.boards.length) return '<p class="empty">No scrapes yet.</p>';
  const rows = model.boards.map((b) => `<tr>
    <td class="strong-text" data-label="Board">${esc(b.name)}</td>
    <td data-label="Last run">${!b.last.ok ? '<span class="pill bad">failed</span>' : b.last.detailsError ? `<span class="pill warn">partial</span> ${esc(b.last.found)} found` : `<span class="pill ok">ok</span> ${esc(b.last.found)} found`}${b.last.error ? `<div class="note">${esc(b.last.error)}</div>` : ''}</td>
    <td data-label="Last OK">${b.lastOk ? esc(shortDate(b.lastOk)) : '<span class="muted">never</span>'}</td>
    <td data-label="Last 7 days">${b.runs.map((r) => `<i class="dot ${r.ok ? 'ok' : 'bad'}" title="${esc(`${shortDate(r.date)}: ${r.ok ? `${r.found} found` : 'failed'}`)}"></i>`).join('')}</td></tr>`).join('');
  return `<div class="table-wrap"><table><thead><tr><th>Board</th><th>Last run (${esc(shortDate(model.boards[0].last.date))})</th><th>Last OK</th><th>Last 7 days</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function applications(model) {
  if (!model.applications.length) return '';
  const rows = model.applications.map((a) => `<tr>
    <td data-label="Status"><span class="pill status-${esc(a.status)}">${esc(a.status)}</span></td>
    <td data-label="Role"><div class="strong-text">${link(a.url, a.position || '(role)')}</div><div class="muted">${esc(a.company)}</div></td>
    <td class="num" data-label="Match">${a.match != null ? `${esc(a.match)}%` : ''}</td>
    <td data-label="Updated">${esc(a.updated ?? a.created)}${a.history?.at(-1)?.note ? `<div class="note">${esc(a.history.at(-1).note)}</div>` : ''}</td></tr>`).join('');
  return `<section class="card wide"><h2>Applications</h2><div class="table-wrap"><table><thead><tr><th>Status</th><th>Role</th><th class="num">Match</th><th>Updated</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

const CSS = `
:root{--bg:#f6f7f9;--card:#fff;--text:#1b1f24;--muted:#5b6470;--line:#e3e6ea;--accent:#1f3a5f;--accent-2:#9fb3cc;--ok:#1e7a46;--bad:#b42318;--up:#1e7a46;--down:#b42318;--chip:#eef1f5}
@media (prefers-color-scheme:dark){:root{--bg:#0f1216;--card:#171b21;--text:#e7eaee;--muted:#9aa4b0;--line:#2a3039;--accent:#8fb4e3;--accent-2:#3a4a60;--ok:#4cc38a;--bad:#ff6b5e;--up:#4cc38a;--down:#ff6b5e;--chip:#222833}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif}
main{max-width:1180px;margin:0 auto;padding:24px 16px 48px}header{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px 24px;align-items:baseline;margin-bottom:16px}
h1{font-size:22px;margin:0}h2{font-size:16px;margin:0 0 12px}h3{font-size:14px;margin:16px 0 8px}
.grid{display:grid;gap:16px;grid-template-columns:repeat(4,1fr)}.two{display:grid;gap:16px;grid-template-columns:2fr 1fr;margin-top:16px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}.wide{margin-top:16px}
.kpi-label{color:var(--muted);font-size:13px}.kpi-value{font-size:30px;font-weight:650;margin:4px 0;font-variant-numeric:tabular-nums}.kpi-detail{font-size:13px}
.muted{color:var(--muted)}.up{color:var(--up)}.down{color:var(--down)}.strong-text{font-weight:600}.note{color:var(--muted);font-size:13px;margin-top:2px}
.table-wrap{overflow-x:auto}table{width:100%;border-collapse:collapse}th,td{text-align:left;vertical-align:top;padding:8px 10px;border-top:1px solid var(--line)}th{font-size:12px;color:var(--muted);font-weight:600;border-top:0}
.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}a{color:var(--accent)}code{background:var(--chip);padding:1px 5px;border-radius:4px}
.match{display:inline-block;min-width:46px;padding:2px 6px;border-radius:6px;background:var(--chip);font-weight:600}.match.strong{background:var(--accent);color:var(--card)}
.pill{display:inline-block;padding:1px 8px;border-radius:999px;font-size:12px;font-weight:600;background:var(--chip)}.pill.ok{color:var(--ok)}.pill.warn{color:#b26b00}.pill.bad{color:var(--bad)}
.status-interview,.status-offer,.status-accepted{color:var(--ok)}.status-rejected,.status-ghosted,.status-withdrawn{color:var(--muted)}
.dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:4px}.dot.ok{background:var(--ok)}.dot.bad{background:var(--bad)}
.pipe-row{display:grid;grid-template-columns:84px 1fr 32px;gap:8px;align-items:center;margin:6px 0;font-size:14px}.pipe-label{text-transform:capitalize}
.pipe-track{background:var(--chip);border-radius:6px;height:12px;overflow:hidden}.pipe-bar{display:block;height:100%;background:var(--accent);border-radius:6px}
.bar-all{fill:var(--accent-2)}.bar-strong{fill:var(--accent)}.axis{fill:var(--muted);font-size:11px}.gridline{stroke:var(--line)}
.legend{display:flex;gap:16px;font-size:13px;color:var(--muted);margin-top:6px}.sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px}.sw.strong{background:var(--accent)}.sw.all{background:var(--accent-2)}
.banner{background:var(--card);border:1px solid var(--bad);border-left-width:4px;border-radius:12px;padding:12px 16px;margin-bottom:16px}.empty{color:var(--muted)}ul.plain{list-style:none;padding:0;margin:0}ul.plain li{padding:6px 0;border-top:1px solid var(--line)}svg{width:100%;height:auto}
footer{margin-top:24px;color:var(--muted);font-size:12px}
@media (max-width:900px){.grid{grid-template-columns:repeat(2,1fr)}.two{grid-template-columns:1fr}}
@media (max-width:600px){.grid{grid-template-columns:1fr 1fr;gap:10px}.kpi{padding:12px}.kpi-value{font-size:24px}.kpi-label,.kpi-detail{font-size:12px}
thead{display:none}table,tbody,tr,td{display:block;width:100%}tr{border-top:1px solid var(--line);padding:10px 0}td{border:0;padding:2px 0;text-align:left}
td[data-label]::before{content:attr(data-label) " ";color:var(--muted);font-size:12px;margin-right:6px}td.num{text-align:left}td[data-label=Role]::before{content:none}}`;

// A daily tool that silently stops is the worst failure: say so first, in words.
function staleBanner(model) {
  if (!model.latest) return '';
  const days = Math.round((Date.parse(model.today) - Date.parse(model.latest)) / 86_400_000);
  if (days < 2) return '';
  return `<div class="banner" role="alert"><strong>No hunt for ${days} days.</strong> The last shortlist is from ${esc(shortDate(model.latest))}. Check that the scheduled task is running (the computer awake, Claude and Chrome open), or run <code>/hunt</code> now.</div>`;
}

export function renderDashboard(model) {
  const k = model.kpis;
  const ran = model.days.some((d) => Date.parse(model.today) - Date.parse(d.date) < 7 * 86_400_000);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Job hunt dashboard</title><style>${CSS}</style></head><body><main>
<header><h1>Job hunt</h1><div class="muted">Updated ${esc(model.today)}${model.latest ? ` · latest run ${esc(shortDate(model.latest))}` : ''}</div></header>
${staleBanner(model)}<div class="grid">
  ${kpi('Leads shortlisted, last 7 days', k.shortlisted7, delta(k.shortlisted7, k.shortlistedPrev7, ran))}
  ${kpi(`Strong matches (${model.minMatch}%+), last 7 days`, k.strong7, delta(k.strong7, k.strongPrev7, ran))}
  ${kpi('Active applications', k.active, '<span class="muted">applied, screening, interview or offer</span>')}
  ${kpi('Interviews · offers', `${k.interviews} · ${k.offers}`, '<span class="muted">open right now</span>')}
</div>
<div class="two">
  <section class="card"><h2>${model.latest ? `Leads from ${esc(shortDate(model.latest))}` : 'Leads'}</h2>${leadsTable(model)}</section>
  <section class="card"><h2>Your pipeline</h2>${pipeline(model)}</section>
</div>
<section class="card wide"><h2>Leads per day, last 30 days</h2>${chart(model.days, model.today, model.minMatch)}</section>
<section class="card wide"><h2>Job boards</h2>${boards(model)}</section>
${applications(model)}
<footer>jobhunt-cli · generated from your local data folder; nothing here leaves your machine.</footer>
</main></body></html>`;
}
