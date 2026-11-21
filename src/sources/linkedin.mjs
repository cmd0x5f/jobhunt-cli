// LinkedIn. Search uses opencli's built-in LinkedIn adapter; descriptions are read from the job page
// directly, because opencli's `linkedin job-detail` can't parse LinkedIn's current (obfuscated) markup.
// Needs a LinkedIn login in Chrome.

import { evalJson, opencli, parseJson, sleep, withSession } from '../browser.mjs';

// The first LinkedIn call after the adapter has been idle often fails with
// "Pre-navigation ... Navigation rejected" and succeeds on retry, so retry a few times.
function linkedinCall(args) {
  for (let attempt = 1; ; attempt++) {
    try {
      return parseJson(opencli(['linkedin', ...args, '-f', 'json'], { timeout: 240_000 }));
    } catch (e) {
      if (/AUTH_REQUIRED/.test(e.message)) throw new Error('Not signed in to LinkedIn in Chrome');
      if (attempt === 3) throw e;
      sleep(5000 * attempt);
    }
  }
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
        const url = (r.url || '').split('?')[0];
        if (!url || byUrl.has(url)) continue;
        const age = ageDays(r.listed);
        if (age == null || age > maxAgeDays) continue;
        const loc = r.location || '';
        byUrl.set(url, {
          key: `linkedin:${url.match(/(\d{6,})/)?.[1] || url}`,
          source: 'LinkedIn',
          id: url.match(/(\d{6,})/)?.[1] || url,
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
        });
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
          opencli(['browser', 'jh-linkedin', 'open', j.url]);
          opencli(['browser', 'jh-linkedin', 'wait', 'text', 'About the job']);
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
