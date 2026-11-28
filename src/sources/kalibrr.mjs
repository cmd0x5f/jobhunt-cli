// Kalibrr (Philippines and Indonesia). Uses the site's own job-board search API from a tab on the site.

import { HTML_TO_TEXT, evalJson, sleep, withSession } from '../browser.mjs';

/**
 * One row from the in-page search mapping → a job, or null when it is in another country or older than
 * `cutoff`.
 */
export function toJob(x, { country, cutoff, chars }) {
  if (x.country && x.country !== country) return null;
  if (new Date(x.activated) < cutoff) return null;
  return {
    key: `kalibrr:${x.id}`,
    source: 'Kalibrr',
    id: String(x.id),
    title: x.name,
    company: x.company,
    location: [x.city, x.region].filter(Boolean).join(', '),
    setup: x.wfh ? 'Remote' : x.hybrid ? 'Hybrid' : 'On-site',
    type: x.tenure || '',
    salary: x.salary,
    postedAt: x.activated,
    posted: '',
    url: `https://www.kalibrr.com/c/${x.companyCode}/jobs/${x.id}/${x.slug}`,
    description: (x.description || '').slice(0, chars),
  };
}

export default {
  name: 'Kalibrr',

  search({ cfg, cutoff, chars }) {
    const country = cfg.country ?? 'Philippines';
    return withSession('jh-kalibrr', 'https://www.kalibrr.com/home', () => {
      const byId = new Map();
      for (const kw of cfg.keywords) {
        const q = new URLSearchParams({ limit: '60', offset: '0', text: kw, sort_field: 'activation_date', sort_direction: 'desc' });
        const res = evalJson('jh-kalibrr', `${HTML_TO_TEXT}
          fetch('/kjs/job_board/search?${q}').then(r=>r.json()).then(j=>JSON.stringify((j.jobs||[]).map(x=>({
            id:x.id, name:x.name, company:x.company_name, companyCode:x.company?.code, slug:x.slug,
            country:x.google_location?.address_components?.country, city:x.google_location?.address_components?.city,
            region:x.google_location?.address_components?.region,
            wfh:x.is_work_from_home, hybrid:x.is_hybrid, tenure:x.tenure, activated:x.activation_date,
            salary:x.salary_shown?[x.base_salary,x.maximum_salary,x.salary_currency,x.salary_interval].filter(v=>v!=null).join(' '):'',
            description:htmlToText(x.description)+'\\n\\nQualifications:\\n'+htmlToText(x.qualifications)
          }))))`);
        for (const x of res) {
          if (byId.has(x.id)) continue;
          const job = toJob(x, { country, cutoff, chars });
          if (job) byId.set(x.id, job);
        }
        sleep(800);
      }
      return [...byId.values()];
    });
  },
};
