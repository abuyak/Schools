/**
 * source-tracking.js: where a visit came from (owner, 2026-12-10: "build source tracking in", for telling ad visitors apart).
 * The page sends up to four short values (the utm_source, utm_medium and utm_campaign tags on the link the visitor followed, and the NAME of the site
 * that linked to us); the server cleans them here before anything is logged. Pure: no imports, so it is testable alone.
 *
 * Only letters, digits, dot, underscore and hyphen survive (a campaign tag like "primary-deadline-jan"), lower-cased, spaces turned into hyphens, and each
 * value is kept only if it then fits its length. Anything else (a quote, a newline, markup, a long string) drops that one value, never the request, and never
 * reaches a log line as it was typed.
 */
export const MAX_TAG = 40;        // utm_source, utm_medium
export const MAX_CAMPAIGN = 60;   // utm_campaign
export const MAX_REF = 60;        // a host name such as "facebook.com"

const SAFE = /^[a-z0-9._-]+$/;

/** One value cleaned, or '' when it is not usable. */
export function cleanTag(value, max = MAX_TAG) {
  if (typeof value !== 'string') return '';
  const v = value.trim().toLowerCase().replace(/\s+/g, '-');
  return v.length > 0 && v.length <= max && SAFE.test(v) ? v : '';
}

/**
 * The log fields for a request: { utm_source, utm_medium, utm_campaign, ref_host }, with only the usable ones present.
 * The names carry the utm_ prefix so they cannot clash with the logs' own "src" and "source" fields.
 * @param {any} raw  what the page sent: { source, medium, campaign, ref } (anything else is ignored)
 */
export function cleanSource(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const source = cleanTag(raw.source), medium = cleanTag(raw.medium), campaign = cleanTag(raw.campaign, MAX_CAMPAIGN), ref = cleanTag(raw.ref, MAX_REF);
  if (source) out.utm_source = source;
  if (medium) out.utm_medium = medium;
  if (campaign) out.utm_campaign = campaign;
  if (ref) out.ref_host = ref;
  return out;
}
