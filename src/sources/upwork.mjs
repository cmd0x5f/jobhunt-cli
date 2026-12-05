// Upwork freelance gigs (part-time / contract work). opencli's `upwork search` adapter expects page
// state Upwork no longer ships, so the job tiles are read from the search page itself. Tiles carry
// stable data-test attributes and the full description, so no detail fetch is needed.
// Needs an Upwork login in Chrome.

import { evalJson, opencli, sleep, withSession } from '../browser.mjs';

/**
 * The search page for `kw`. Upwork's tiles stopped showing client details (late 2026), so whether a client's
 * payment is verified can't be read per gig; instead the search asks Upwork for verified clients only
 * (its own "Payment verified" filter), unless `verified_only: false` in config.
 */
export const searchUrl = (kw, cfg = {}) => `https://www.upwork.com/nx/search/jobs/?${new URLSearchParams({
  q: kw, sort: 'recency', per_page: '50', ...(cfg.verified_only !== false ? { payment_verified: '1' } : {}),
})}`;

/** One job tile read from the search page → a job, or null when it is older than `maxAgeDays`. */
export function toJob(r, { maxAgeDays, ageDays, chars, verifiedOnly = false }) {
  const posted = (r.posted || '').split('·')[0].replace(/^Posted\s*/, '').trim();
  const age = ageDays(posted);
  if (age != null && age > maxAgeDays) return null;
  return {
    key: `upwork:${r.uid}`,
    source: 'Upwork',
    id: r.uid,
    title: r.title,
    company: `Upwork client${r.clientLocation ? ` (${r.clientLocation})` : ''}`,
    location: 'Remote',
    setup: 'Remote',
    type: [r.jobType, r.duration].filter(Boolean).join(' · '),
    salary: [r.jobType, r.budget].filter(Boolean).join(' '),
    postedAt: '',
    posted,
    url: r.url,
    description: (r.description || '').slice(0, chars),
    upwork: { experience: r.experience, proposals: r.proposals, paymentVerified: verifiedOnly || !!r.paymentVerified, clientSpent: (r.spent || '').replace(/\s*spent$/, ' spent'), skills: r.skills || [] },
  };
}

export default {
  name: 'Upwork',

  search({ cfg, maxAgeDays, ageDays, chars }) {
    const byId = new Map();
    const failures = [];
    for (const kw of cfg.keywords) {
      const url = searchUrl(kw, cfg);
      let tiles;
      try {
        tiles = withSession('jh-upwork', url, () => {
          try {
            opencli(['browser', 'wait', 'selector', '[data-test="JobTile"]', '--session', 'jh-upwork']);
          } catch {
            const href = evalJson('jh-upwork', 'JSON.stringify(location.href)');
            if (/login|signup/.test(href)) throw new Error('Not signed in to Upwork in Chrome');
            return [];
          }
          return evalJson('jh-upwork', `JSON.stringify([...document.querySelectorAll('[data-test="JobTile"]')].map(t=>{
            const q=(s)=>t.querySelector('[data-test~="'+s+'"]');
            const txt=(s)=>q(s)?.textContent.replace(/\\s+/g,' ').trim()||'';
            const link=q('job-tile-title-link');
            return {uid:t.dataset.evJobUid, title:link?.textContent.trim(), url:link?.href.split('?')[0],
              posted:txt('job-pubilshed-date'), proposals:txt('proposals-tier'), paymentVerified:!!q('payment-verified') && !/unverified/i.test(txt('payment-verified')),
              spent:txt('total-spent'), clientLocation:txt('location').replace(/^Location\\s*/,''), jobType:txt('job-type-label'),
              experience:txt('experience-level'), duration:txt('duration-label'), budget:txt('is-fixed-price'),
              skills:[...t.querySelectorAll('[data-test~="token"]')].map(e=>e.textContent.trim()),
              description:q('JobDescription')?.textContent.trim()||''};
          }))`);
        });
      } catch (e) {
        if (/signed in/.test(e.message)) throw e;
        failures.push(`${kw}: ${e.message}`);
        continue;
      }
      for (const r of tiles) {
        if (!r.uid || byId.has(r.uid)) continue;
        const job = toJob(r, { maxAgeDays, ageDays, chars, verifiedOnly: cfg.verified_only !== false });
        if (job) byId.set(r.uid, job);
      }
      sleep(1500);
    }
    if (failures.length === cfg.keywords.length) throw new Error(failures[0]);
    return [...byId.values()];
  },
};
