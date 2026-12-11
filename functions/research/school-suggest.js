/**
 * "Did you mean": when a school name matches nothing, offer the open schools whose names are closest, from the bundled
 * GIAS register (no network, no model). A suggestion is only ever a suggestion: nothing is picked for the visitor.
 */
import { giasSchools } from './local-data.js';
import { distinctiveWords, wordSimilarity, SCHOOL_WORDS } from './name-match.js';

const MIN_SCORE = 0.7;   // of the distinctive words asked for, at least this share (weighted by how alike) must be matched

const plainWords = (n) => String(n).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);

let _prepared = null;
const prepared = () => _prepared ??= giasSchools()
  .filter(s => /^open/i.test(s['EstablishmentStatus (name)'] ?? 'Open'))
  .map(s => ({ s, words: distinctiveWords(s.EstablishmentName), all: new Set(plainWords(s.EstablishmentName)) }))
  .filter(x => x.words.length);

/**
 * @param {string} name  what the visitor typed
 * @returns {{urn, name, la, postcode, score}[]}  up to `limit`, best first (empty when nothing is close enough or the
 *          name has no distinctive word to compare, e.g. just "Primary School")
 */
/** A suggestion this close, and clearly ahead of the next, is used as typed-by-mistake instead of only offered (the register search found nothing for the typed name). */
export const CONFIDENT_SCORE = 0.9;
export const CONFIDENT_GAP = 0.08;

/**
 * The one school a misspelt name plainly means, or null: the best suggestion scores at least CONFIDENT_SCORE AND the runner-up is at least
 * CONFIDENT_GAP behind (or there is none). Anything less sure stays a "did you mean" for the visitor to choose from.
 * @returns {{urn, name, la, postcode, score}|null}
 */
export function confidentCorrection(name) {
  const [best, next] = suggestSchools(name, 2);
  if (!best || best.score < CONFIDENT_SCORE) return null;
  if (next && best.score - next.score < CONFIDENT_GAP) return null;
  return best;
}

export function suggestSchools(name, limit = 3) {
  // A misspelt kind-of-school word ("Grammer", "Scool") says nothing about WHICH school: leave it out of the comparison.
  const kindWords = [...SCHOOL_WORDS].filter(k => k.length >= 6);
  const asked = distinctiveWords(name);
  const wanted = asked.filter(w => !kindWords.some(k => wordSimilarity(w, k) >= 0.85));
  if (!wanted.length) return [];
  // The kind of school the visitor typed (also when misspelt): "Grammer" is "grammar", "Scool" is "school". A school of that kind ranks first.
  const typedKinds = [...asked, ...plainWords(name)].map(w => [...SCHOOL_WORDS].find(k => k.length >= 5 && wordSimilarity(w, k) >= 0.85)).filter(Boolean);
  const out = [];
  for (const { s, words, all } of prepared()) {
    let sum = 0;
    for (const w of wanted) {
      let best = 0;
      for (const h of words) { const v = wordSimilarity(w, h); if (v > best) best = v; if (best === 1) break; }
      sum += best;
    }
    const score = sum / wanted.length - 0.02 * Math.max(0, words.length - wanted.length)   // a name with extra words is slightly less likely
      + 0.03 * new Set(typedKinds.filter(k => all.has(k))).size;
    if (score >= MIN_SCORE) out.push({ urn: s.urn, name: s.EstablishmentName, la: s['LA (name)'] ?? null, postcode: s.Postcode ?? null, score: Number(score.toFixed(3)) });
  }
  const cutoff = Math.max(MIN_SCORE, Math.max(0, ...out.map(x => x.score)) - 0.1);   // only the near-best: a weak third guess is worse than none
  out.splice(0, out.length, ...out.filter(x => x.score >= cutoff));
  out.sort((a, b) => b.score - a.score || a.name.length - b.name.length || a.name.localeCompare(b.name));
  return out.slice(0, limit);
}
