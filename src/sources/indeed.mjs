// Indeed. Its posting pages sit behind a Cloudflare check that wants a human, and this tool does not
// try to get around it, so only search-result cards are collected. Indeed also plants invisible decoy
// cards with fake job keys to catch scrapers; only cards that are actually visible are kept.

import { evalJson, opencli, sleep, withSession } from '../browser.mjs';

/** One visible search-result card → a job. Setup, type and salary are read from the card's attributes. */
export function toJob(c, { host, maxAgeDays }) {
  const loc = c.location || '';
  const attrs = c.attrs || [];
  return {
    key: `indeed:${c.jk}`,
    source: 'Indeed',
    id: c.jk,
    title: c.title,
    company: c.company || '',
    location: loc,
    setup: /remote|home ?based|wfh/i.test(`${loc} ${c.title}`) ? 'Remote' : /hybrid/i.test(loc) ? 'Hybrid' : '',
    type: attrs.filter((a) => /time|contract|temporary|internship|permanent/i.test(a)).join(', '),
    salary: attrs.filter((a) => /\d/.test(a) && /hour|month|year|week|day|₱|\$|£|€|PHP|USD|SGD|MYR/i.test(a)).join(', '),
    postedAt: '',
    posted: `Within last ${maxAgeDays} days`,
    url: `https://${host}/viewjob?jk=${c.jk}`,
    description: `(Listing card only — Indeed blocks automated reads of the full posting.)\n${c.text || ''}`,
  };
}

export default {
  name: 'Indeed',

  search({ cfg, maxAgeDays }) {
    const host = `${cfg.site ?? 'www'}.indeed.com`;
    const byId = new Map();
    for (const kw of cfg.keywords) {
      const url = `https://${host}/jobs?${new URLSearchParams({ q: kw, l: cfg.location ?? '', fromage: String(maxAgeDays), sort: 'date' })}`;
      const cards = withSession('jh-indeed', url, () => {
        try { opencli(['browser', 'wait', 'selector', '.job_seen_beacon', '--session', 'jh-indeed']); } catch { return []; }
        return evalJson('jh-indeed', `JSON.stringify([...document.querySelectorAll('.job_seen_beacon')].filter(c=>c.offsetParent).map(c=>{
          const a=c.querySelector('a[data-jk]');
          return {jk:a?.dataset.jk, title:c.querySelector('a[data-jk] span[title]')?.getAttribute('title')||a?.innerText,
            company:c.querySelector('[data-testid=company-name]')?.innerText, location:c.querySelector('[data-testid=text-location]')?.innerText,
            attrs:[...c.querySelectorAll('[data-testid*=attribute_snippet]')].map(e=>e.innerText), text:c.innerText};
        }).filter(x=>x.jk))`);
      });
      for (const c of cards) if (!byId.has(c.jk)) byId.set(c.jk, toJob(c, { host, maxAgeDays }));
      sleep(1500);
    }
    return [...byId.values()];
  },
};
