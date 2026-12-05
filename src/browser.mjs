// Thin helpers over opencli (https://www.npmjs.com/package/@jackwener/opencli), which drives the
// user's own Chrome through its Browser Bridge extension. Requests come from a real, logged-in
// browser, so boards that block server-side fetches serve them normally.

import { execFileSync } from 'node:child_process';

/** Runs opencli and returns the `data` of its JSON envelope; a `{ok:false}` envelope becomes an Error. */
export function opencli(args, { timeout = 180_000 } = {}) {
  let out;
  try {
    out = execFileSync('opencli', args, {
      encoding: 'utf8',
      timeout,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, OPENCLI_BROWSER_COMMAND_TIMEOUT: '170' },
    });
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error('opencli is not installed. Run: npm install -g @jackwener/opencli');
    // A failed command still prints its envelope on stdout; without one (a timeout, a crash) say what happened.
    if (!e.stdout?.trim()) throw new Error(e.stderr?.trim().split('\n')[0] || e.message);
    out = e.stdout;
  }
  return envelopeData(out);
}

/** The `data` of opencli's `{ok, data}` / `{ok:false, error:{code, message}}` output. */
export function envelopeData(out) {
  const res = parseJson(out);
  if (res?.ok === false) throw new Error(`${res.error?.code ?? 'ERROR'}: ${res.error?.message ?? 'opencli command failed'}`);
  return res.data;
}

/** JSON from opencli's stdout, ignoring the "Update available" notice it can print after the result. */
export function parseJson(out) {
  const s = out.trim();
  try {
    return JSON.parse(s);
  } catch {
    return JSON.parse(s.slice(0, Math.max(s.lastIndexOf(']'), s.lastIndexOf('}')) + 1));
  }
}

/** Runs `js` in the page; `js` must evaluate to a JSON string (or a promise of one). */
export const evalJson = (session, js) => JSON.parse(opencli(['browser', 'eval', js, '--session', session]));

/** Opens `startUrl` in a background tab named `session`, runs `fn`, and always releases the tab. */
export function withSession(session, startUrl, fn) {
  opencli(['browser', 'open', startUrl, '--session', session, '--window', 'background']);
  try {
    return fn();
  } finally {
    try { opencli(['browser', 'close', '--session', session], { timeout: 30_000 }); } catch {}
  }
}

export const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** In-page snippet defining htmlToText(html): readable plain text with line breaks kept. */
export const HTML_TO_TEXT = `var htmlToText=(h)=>{const d=new DOMParser().parseFromString('<div>'+(h||'')+'</div>','text/html');
d.querySelectorAll('li').forEach(n=>n.prepend('• '));
d.querySelectorAll('p,li,br,div,h1,h2,h3,h4,tr').forEach(n=>n.append('\\n'));
return d.body.textContent.replace(/\\n{3,}/g,'\\n\\n').trim()};`;
