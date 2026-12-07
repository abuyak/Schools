/**
 * The admin key (the _adminKey a request may carry to use the admin-only overrides: a feature set, a model, a prompt file,
 * debug output, and no daily limit). Compared in constant time so the time taken does not reveal how much of a guess was right,
 * and never when no key is configured (an empty setting must not match an empty or missing guess).
 */
import { createHash, timingSafeEqual } from 'crypto';

const digest = (s) => createHash('sha256').update(String(s)).digest();

/** @param {unknown} given what the request carried  @param {string|undefined} configured the ADMIN_KEY setting */
export function adminKeyMatches(given, configured) {
  if (typeof configured !== 'string' || configured === '') return false;
  if (typeof given !== 'string' || given === '') return false;
  return timingSafeEqual(digest(given), digest(configured));   // equal-length digests: no length leak
}
