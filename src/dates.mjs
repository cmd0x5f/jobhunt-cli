// Date helpers. Every date is computed in the user's configured time zone, so a run at 6 AM in
// Manila and one in London both name their files after their own local day.

/** YYYY-MM-DD for `d` in time zone `tz`. */
export const localDate = (tz, d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: tz });

/**
 * Age in whole days of a board's "posted" text, or null when it can't tell.
 * Handles ISO dates ("2026-10-09", LinkedIn) and relative text ("52m ago", "4h ago", "2d ago",
 * "2 days ago", "1 week ago", "Just posted", "Today", "Yesterday", "30+ days ago").
 */
export function ageDays(text = '', tz = 'UTC', now = new Date()) {
  const iso = String(text).match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
  if (iso) return Math.max(0, Math.round((Date.parse(localDate(tz, now)) - Date.parse(iso)) / 86_400_000));
  const t = String(text).toLowerCase();
  if (/just|today|now|minute|hour|\d+\s*[mh]\b/.test(t)) return 0;
  if (/yesterday/.test(t)) return 1;
  const n = parseInt(t.match(/(\d+)/)?.[1] ?? '', 10);
  if (Number.isNaN(n)) return null;
  if (/week|\d+\s*w\b/.test(t)) return n * 7;
  if (/month/.test(t)) return n * 30;
  if (/day|\d+\s*d\b/.test(t)) return n;
  return null;
}
