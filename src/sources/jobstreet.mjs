// JobStreet (SEEK Asia). Opens the site's own search page in a tab and reads the results it renders
// (window.SEEK_APOLLO_DATA), so it sees exactly what the user's browser sees. The older
// /api/jobsearch/v5/search endpoint now answers with a Cloudflare block page.

import { HTML_TO_TEXT, evalJson, opencli, sleep, withSession } from '../browser.mjs';

// Tested: ph. The others use the same page layout but have not been run live yet.
const SITES = { ph: 'ph.jobstreet.com', my: 'my.jobstreet.com', sg: 'sg.jobstreet.com', id: 'id.jobstreet.com' };

const site = (cfg) => {
  const host = SITES[cfg.site ?? 'ph'];
  if (!host) throw new Error(`sources.jobstreet.site "${cfg.site}" is not one of ${Object.keys(SITES).join(', ')}`);
  return host;
};

// The rendered search results, with the location and work-arrangement references resolved.
const READ_RESULTS = `(()=>{const d=window.SEEK_APOLLO_DATA||{};const q=d.ROOT_QUERY||{};
const k=Object.keys(q).find(k=>k.startsWith('jobSearchV7'));
if(!k)throw new Error('no search results on '+location.href+' ('+document.title+')');
const r=(x)=>x&&x.__ref?d[x.__ref]:x;
return JSON.stringify(q[k].results.jobs.map(j=>({...j,location:r(j.location),workArrangements:(j.workArrangements||[]).map(r)})))})()`;

// The figure behind a salary the employer chose to hide, e.g. "PHP 19,000 (monthly)"; '' when shown or absent.
const hiddenSalary = (j) => {
  const s = j.salary;
  if (!j.cjs?.salary?.hideSalary || !s?.min) return '';
  const range = [s.min, s.max].filter((n, i) => n && (i === 0 || n !== s.min)).map((n) => n.toLocaleString('en-US')).join(' – ');
  return `${s.currency ?? ''} ${range}${s.period ? ` (${s.period})` : ''}`.trim();
};

// Apollo stores fields queried with arguments under keys like 'label({"locale":"en-PH"})'.
const arg = (o, name) => Object.entries(o || {}).find(([k]) => k === name || k.startsWith(`${name}(`))?.[1];

/** One job from JobStreet's rendered search results → a job (see docs/adding-a-board.md). */
export const toJob = (j, host) => ({
  key: `jobstreet:${j.id}`,
  source: 'JobStreet',
  id: j.id,
  title: j.title,
  company: j.advertiser?.name || j.organisation?.name || '',
  location: j.location?.displayName?.text || '',
  setup: (j.workArrangements || []).map((w) => w?.label?.text).filter(Boolean).join(', '),
  type: (j.cjs?.workTypes || []).map((w) => arg(w, 'name')).filter(Boolean).join(', '),
  salary: j.cjs?.salary?.hideSalary ? '' : j.cjs?.salary?.displayValue || '',
  salaryHidden: hiddenSalary(j), // never the advertised salary: the posting doesn't show it
  postedAt: j.listedAt?.dateTimeUtc,
  posted: arg(j.listedAt, 'label'),
  url: `https://${host}/job/${j.id}`,
  teaser: j.abstract || '',
  description: '',
});

export default {
  name: 'JobStreet',

  search({ cfg, maxAgeDays }) {
    const host = site(cfg);
    return withSession('jh-jobstreet', `https://${host}/`, () => {
      const byId = new Map();
      for (const kw of cfg.keywords) {
        // shortcut: first results page only (30 newest); add &page=2 if a keyword often has more new ones a day.
        const q = new URLSearchParams({ keywords: kw, daterange: String(maxAgeDays), sortmode: 'ListedDate' });
        opencli(['browser', 'open', `https://${host}/jobs?${q}`, '--session', 'jh-jobstreet', '--window', 'background']);
        for (const j of evalJson('jh-jobstreet', READ_RESULTS)) if (!byId.has(j.id)) byId.set(j.id, toJob(j, host));
        sleep(800);
      }
      return [...byId.values()];
    });
  },

  // Full descriptions, fetched only for postings that survived filtering.
  fillDetails(jobs, { cfg, chars }) {
    if (!jobs.length) return;
    const host = site(cfg);
    withSession('jh-jobstreet', `https://${host}/`, () => {
      for (let i = 0; i < jobs.length; i += 5) {
        const batch = jobs.slice(i, i + 5);
        const texts = evalJson('jh-jobstreet', `${HTML_TO_TEXT}
          Promise.all(${JSON.stringify(batch.map((j) => j.id))}.map(id=>fetch('/job/'+id).then(r=>r.text()).then(h=>{
            const d=new DOMParser().parseFromString(h,'text/html');
            const el=d.querySelector('[data-automation=jobAdDetails]');
            return el?htmlToText(el.innerHTML):'';
          }).catch(()=>''))).then(a=>JSON.stringify(a))`);
        batch.forEach((j, n) => { j.description = (texts[n] || j.teaser).slice(0, chars); });
        sleep(1000);
      }
    });
  },
};
