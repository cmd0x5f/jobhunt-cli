// LinkedIn. Search uses opencli's built-in LinkedIn adapter; descriptions are read from the job page
// directly, because opencli's `linkedin job-detail` can't parse LinkedIn's current (obfuscated) markup.
// Needs a LinkedIn login in Chrome.

import { evalJson, opencli, sleep, withSession } from '../browser.mjs';

// The first LinkedIn call after the adapter has been idle often fails with
// "Pre-navigation ... Navigation rejected" and succeeds on retry, so retry a few times.
function linkedinCall(args) {
  for (let attempt = 1; ; attempt++) {
    try {
      return opencli(['linkedin', ...args, '-f', 'json'], { timeout: 240_000 });
    } catch (e) {
      if (/AUTH_REQUIRED/.test(e.message)) throw new Error('Not signed in to LinkedIn in Chrome');
      if (attempt === 3) throw e;
      sleep(5000 * attempt);
    }
  }
}

/** One row from opencli's `linkedin search` → a job, or null when it has no URL or is too old to tell or keep. */
export function toJob(r, { maxAgeDays, ageDays }) {
  const url = (r.url || '').split('?')[0];
  if (!url) return null;
  const age = ageDays(r.listed);
  if (age == null || age > maxAgeDays) return null;
  const loc = r.location || '';
  const id = url.match(/(\d{6,})/)?.[1] || url;
  return {
    key: `linkedin:${id}`,
    source: 'LinkedIn',
    id,
    title: r.title,
    company: r.company || '',
    location: loc,
    setup: /remote/i.test(loc) ? 'Remote' : /hybrid/i.test(loc) ? 'Hybrid' : /on-?site/i.test(loc) ? 'On-site' : '',
    type: '',
    salary: r.salary || '',
    postedAt: /^\d{4}-\d{2}-\d{2}/.test(r.listed || '') ? r.listed : '',
    posted: r.listed || '',
    url,
    description: '',
  };
}

export default {
  name: 'LinkedIn',

  search({ cfg, maxAgeDays, ageDays }) {
    const byUrl = new Map();
    const failures = [];
    // LinkedIn's own filter only knows 24h / week / month, so ask for a week and filter by age below.
    const window = maxAgeDays <= 1 ? '24h' : maxAgeDays <= 7 ? 'week' : 'month';
    for (const kw of cfg.keywords) {
      let rows;
      try {
        rows = linkedinCall(['search', kw, '--location', cfg.location ?? '', '--date-posted', window, '--limit', '25', '--site-session', 'ephemeral']);
      } catch (e) {
        if (/signed in/.test(e.message)) throw e;
        failures.push(`${kw}: ${e.message}`);
        continue;
      }
      for (const r of rows) {
        const job = toJob(r, { maxAgeDays, ageDays });
        if (job && !byUrl.has(job.url)) byUrl.set(job.url, job);
      }
    }
    if (failures.length === cfg.keywords.length) throw new Error(failures[0]);
    if (failures.length) console.error(`LinkedIn: ${failures.length} keyword search(es) failed: ${failures.join(' | ')}`);
    return [...byUrl.values()];
  },

  // The description is the block under the "About the job" heading; the header above it lists the
  // workplace type and job type as standalone lines ("Remote", "Full-time").
  fillDetails(jobs, { chars }) {
    if (!jobs.length) return;
    let failed = 0;
    withSession('jh-linkedin', 'https://www.linkedin.com/jobs/', () => {
      for (const j of jobs) {
        try {
          opencli(['browser', 'open', j.url, '--session', 'jh-linkedin']);
          opencli(['browser', 'wait', 'text', 'About the job', '--session', 'jh-linkedin']);
          const d = evalJson('jh-linkedin', `(()=>{
            const h=[...document.querySelectorAll('h1,h2,h3,span,div,p')].find(e=>/^about the job$/i.test(e.innerText?.trim()));
            let box=h; while(box && box.innerText.length<300) box=box.parentElement;
            const main=document.querySelector('main')?.innerText||'';
            const header=main.split(/\\nAbout the job\\n/i)[0].split('\\n').map(s=>s.trim());
            return JSON.stringify({
              description: box?.innerText.replace(/^About the job\\s*/i,'').replace(/\\n{3,}/g,'\\n\\n')||'',
              setup: header.find(l=>/^(Remote|Hybrid|On-site)$/i.test(l))||'',
              type: header.find(l=>/^(Full-time|Part-time|Contract|Temporary|Internship|Volunteer)$/i.test(l))||'',
            });
          })()`);
          if (!d.description) throw new Error('no description');
          j.description = d.description.slice(0, chars);
          j.setup = d.setup || j.setup;
          j.type = d.type || j.type;
        } catch {
          failed++;
        }
        sleep(1500);
      }
    });
    if (failed) throw new Error(`${failed}/${jobs.length} LinkedIn job pages couldn't be read`);
  },
};
