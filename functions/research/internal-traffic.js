/**
 * internal-traffic.js: our own visits and test calls are MARKED in the logs (`internal: true`), so the dashboards can leave them out.
 *
 * Two ways to be internal:
 *   1. the caller's address is in INTERNAL_IPS (a comma-separated list the deploy sets from the GitHub repository variable of the same name;
 *      never committed: it holds the owner's own address), or
 *   2. the visit or call is tagged utm_source=internal (a bookmark, `https://schoolscanner.co.uk/?utm_source=internal`, works from any device).
 * The address is compared in memory and is not logged by this feature (platform.log_ip decides whether addresses are logged at all); only
 * the yes/no mark is added. Smoke tests are marked separately (`smoke: true`); the dashboards leave out both.
 */
import { isIP } from 'net';

export const INTERNAL_SOURCE = 'internal';

/** "1.2.3.4, 2001:db8::1" -> Set of the valid addresses (anything else, and the word "none", is ignored) */
export function parseInternalIps(text) {
  return new Set(String(text ?? '').split(/[,\s;]+/).map(s => s.trim().toLowerCase()).filter(s => s && isIP(s)));
}

/**
 * @param {{ip?: string|null, utmSource?: string|null, ips?: Set<string>}} o  `utmSource` is the already-cleaned utm_source tag
 */
export function isInternal({ ip, utmSource, ips = new Set() }) {
  if (utmSource && String(utmSource).toLowerCase() === INTERNAL_SOURCE) return true;
  return typeof ip === 'string' && ips.has(ip.toLowerCase());
}
