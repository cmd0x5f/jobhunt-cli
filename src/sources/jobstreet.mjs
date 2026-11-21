// JobStreet (SEEK Asia). Calls the same JSON search API the site's own page uses, from inside a tab
// on the site, so the request carries the user's real browser session.

import { HTML_TO_TEXT, evalJson, sleep, withSession } from '../browser.mjs';

// Tested: ph. The others use the same API and site keys but have not been run live yet.
const SITES = {
  ph: { host: 'ph.jobstreet.com', siteKey: 'PH-Main', locale: 'en-PH' },
  my: { host: 'my.jobstreet.com', siteKey: 'MY-Main', locale: 'en-MY' },
  sg: { host: 'sg.jobstreet.com', siteKey: 'SG-Main', locale: 'en-SG' },
  id: { host: 'id.jobstreet.com', siteKey: 'ID-Main', locale: 'id-ID' },
};

const site = (cfg) => {
  const s = SITES[cfg.site ?? 'ph'];
  if (!s) throw new Error(`sources.jobstreet.site "${cfg.site}" is not one of ${Object.keys(SITES).join(', ')}`);
  return s;
};

export default {
  name: 'JobStreet',

  search({ cfg, maxAgeDays }) {
    const { host, siteKey, locale } = site(cfg);
    return withSession('jh-jobstreet', `https://${host}/`, () => {
      const byId = new Map();
      for (const kw of cfg.keywords) {
        const q = new URLSearchParams({ siteKey, sourcesystem: 'houston', page: '1', keywords: kw, daterange: String(maxAgeDays), sortmode: 'ListedDate', pageSize: '50', locale });
        const res = evalJson('jh-jobstreet', `fetch('/api/jobsearch/v5/search?${q}').then(r=>r.json()).then(j=>JSON.stringify(j.data||[]))`);
        for (const j of res) {
          if (byId.has(j.id)) continue;
          byId.set(j.id, {
            key: `jobstreet:${j.id}`,
            source: 'JobStreet',
            id: j.id,
            title: j.title,
            company: j.companyName || j.advertiser?.description || '',
            location: (j.locations || []).map((l) => l.label).join('; '),
            setup: j.workArrangements?.displayText || '',
            type: (j.workTypes || []).join(', '),
            salary: j.salaryLabel || '',
            postedAt: j.listingDate,
            posted: j.listingDateDisplay,
            url: `https://${host}/job/${j.id}`,
            teaser: j.teaser || '',
            description: '',
          });
        }
        sleep(800);
      }
      return [...byId.values()];
    });
  },

  // Full descriptions, fetched only for postings that survived filtering.
  fillDetails(jobs, { cfg, chars }) {
    if (!jobs.length) return;
    const { host } = site(cfg);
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
