/**
 * source-tracking.js: where a visit came from (owner, 2026-12-10: "build source tracking in", for telling ad visitors apart).
 * The page sends up to five short values (the utm_source, utm_medium, utm_campaign and utm_term tags on the link the visitor followed, and the NAME of the site
 * that linked to us); the server cleans them here before anything is logged. Pure: no imports, so it is testable alone.
 *
 * Only letters, digits, dot, underscore and hyphen survive (a campaign tag like "primary-deadline-jan"), lower-cased, spaces turned into hyphens, and each
 * value is kept only if it then fits its length. Anything else (a quote, a newline, markup, a long string) drops that one value, never the request, and never
 * reaches a log line as it was typed.
 */
export const MAX_TAG = 40;        // utm_source, utm_medium
export const MAX_CAMPAIGN = 60;   // utm_campaign
export const MAX_REF = 60;        // a host name such as "facebook.com"
export const MAX_TERM = 80;       // utm_term: the keyword an advert matched, e.g. "choosing-a-primary-school"

const SAFE = /^[a-z0-9._-]+$/;

/**
 * utm_term (Google Ads puts the keyword that matched into it with {keyword}): the same cleaning, after taking out apostrophes, so a keyword such as
 * "is my child's school good" becomes "is-my-childs-school-good" instead of being dropped. Nothing else is relaxed.
 */
export function cleanTerm(value, max = MAX_TERM) {
  return typeof value === 'string' ? cleanTag(value.replace(/['\u2018\u2019`]/g, ''), max) : '';
}

/** One value cleaned, or '' when it is not usable. */
export function cleanTag(value, max = MAX_TAG) {
  if (typeof value !== 'string') return '';
  const v = value.trim().toLowerCase().replace(/\s+/g, '-');
  return v.length > 0 && v.length <= max && SAFE.test(v) ? v : '';
}

/**
 * The log fields for a request: { utm_source, utm_medium, utm_campaign, utm_term, ref_host }, with only the usable ones present.
 * The names carry the utm_ prefix so they cannot clash with the logs' own "src" and "source" fields.
 * @param {any} raw  what the page sent: { source, medium, campaign, term, ref } (anything else is ignored)
 */
export function cleanSource(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const source = cleanTag(raw.source), medium = cleanTag(raw.medium), campaign = cleanTag(raw.campaign, MAX_CAMPAIGN), term = cleanTerm(raw.term), ref = cleanTag(raw.ref, MAX_REF);
  if (source) out.utm_source = source;
  if (medium) out.utm_medium = medium;
  if (campaign) out.utm_campaign = campaign;
  if (term) out.utm_term = term;
  if (ref) out.ref_host = ref;
  return out;
}
