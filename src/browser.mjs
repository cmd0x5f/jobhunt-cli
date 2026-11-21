// Thin helpers over opencli (https://www.npmjs.com/package/@jackwener/opencli), which drives the
// user's own Chrome through its Browser Bridge extension. Requests come from a real, logged-in
// browser, so boards that block server-side fetches serve them normally.

import { execFileSync } from 'node:child_process';

export function opencli(args, { timeout = 180_000 } = {}) {
  try {
    return execFileSync('opencli', args, {
      encoding: 'utf8',
      timeout,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, OPENCLI_BROWSER_COMMAND_TIMEOUT: '170' },
    });
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error('opencli is not installed. Run: npm install -g @jackwener/opencli');
    // opencli prints a YAML error envelope ("code: ...", "message: ...") — surface that, not the argv.
    const out = `${e.stdout || ''}\n${e.stderr || ''}`;
    const code = out.match(/^\s*code:\s*(.+)$/m)?.[1];
    const message = out.match(/^\s*message:\s*'?(.+?)'?$/m)?.[1] || out.match(/✖\s*(.+)/)?.[1] || e.message;
    throw new Error(code ? `${code}: ${message}` : message);
  }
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
export const evalJson = (session, js) => parseJson(opencli(['browser', session, 'eval', js]));

/** Opens `startUrl` in a background tab named `session`, runs `fn`, and always releases the tab. */
export function withSession(session, startUrl, fn) {
  opencli(['browser', session, 'open', startUrl, '--window', 'background']);
  try {
    return fn();
  } finally {
    try { opencli(['browser', session, 'close'], { timeout: 30_000 }); } catch {}
  }
}

export const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** In-page snippet defining htmlToText(html): readable plain text with line breaks kept. */
export const HTML_TO_TEXT = `var htmlToText=(h)=>{const d=new DOMParser().parseFromString('<div>'+(h||'')+'</div>','text/html');
d.querySelectorAll('li').forEach(n=>n.prepend('• '));
d.querySelectorAll('p,li,br,div,h1,h2,h3,h4,tr').forEach(n=>n.append('\\n'));
return d.body.textContent.replace(/\\n{3,}/g,'\\n\\n').trim()};`;
