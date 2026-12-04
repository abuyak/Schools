/**
 * verdict.js — the verdict block at the top of an answer (feature platform.verdict_block).
 *
 * The verdict is a short headline plus one sentence of why. Branches 1 and 2 get the words from the model's first (cheap) call;
 * Branch 3 builds them from the computed area assessment, with no model. The COLOUR is never the model's choice: it is worked out
 * here from the scorecard ratings (Branch 1) or from the assessment (Branch 3); Branch 2 is neutral because "which school is
 * better" is not a good or bad result. If the words are missing or unusable the verdict is null and the page shows its plain header.
 */

const WORDS = (n) => String(n ?? '').trim().split(/\s+/).filter(Boolean).length;
const tidy = (s) => String(s ?? '').replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim();
const cap = (s, n) => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/\s+\S*$/, '')}…`);

/** The model's {headline, reason}, cleaned and bounded; null if there is no usable headline. */
export function cleanVerdict(raw) {
  const headline = tidy(raw?.headline);
  if (headline.length < 8 || WORDS(headline) < 2) return null;
  return { headline: cap(headline, 160), reason: cap(tidy(raw?.reason), 260) };
}

const POINTS = { strong: 2, good: 1, mixed: 0, weak: -2 };

/**
 * good / mixed / caution from the scorecard ratings (strong, good, mixed, weak; "unknown" is ignored). null with fewer than two rated rows:
 * a colour on one number would claim more than the data says.
 */
export function toneFromScorecard(scorecard) {
  const rated = (Array.isArray(scorecard) ? scorecard : []).map(r => POINTS[String(r?.rating ?? '').toLowerCase()]).filter(n => n !== undefined);
  if (rated.length < 2) return null;
  const weak = rated.filter(n => n < 0).length;
  const avg = rated.reduce((a, b) => a + b, 0) / rated.length;
  if (weak >= 2 || avg < 0) return 'caution';
  if (weak === 0 && avg >= 0.8) return 'good';
  return 'mixed';
}

/** What the parent said matters to them, if the question carries it (the page joins the optional field in as "What matters to me: ..."). */
export function mattersFromQuestion(question) {
  const m = /What matters to me:\s*([\s\S]+)$/i.exec(String(question ?? ''));
  return m ? cap(tidy(m[1]), 300) : '';
}

/**
 * The colour for Branch 1: the scorecard says how good the school is in general, the model's "outlook" says how the headline reads for
 * THIS parent ("probably not the best fit for a creative child" on a school with a strong scorecard). The outlook can only LOWER the
 * colour, never raise it: a negative outlook is a caution, a mixed one is at most amber.
 */
export function toneWithOutlook(base, outlook) {
  const o = String(outlook ?? '').toLowerCase();
  if (o === 'negative') return 'caution';
  if (o === 'mixed' && base === 'good') return 'mixed';
  return base;
}

/**
 * The verdict for Branch 1 (tone from the scorecard, lowered by the outlook) or Branch 2 (tone 'neutral').
 * @param {{raw:object, scorecard:object[], question:string, branch:string}} o
 * @returns {{headline:string, reason:string, tone:string, matters?:string}|null}
 */
export function buildVerdict({ raw, scorecard, question, branch }) {
  const v = cleanVerdict(raw);
  if (!v) return null;
  const tone = branch === 'prompt_branch_2' ? 'neutral' : toneWithOutlook(toneFromScorecard(scorecard) ?? 'neutral', raw?.outlook);
  const matters = mattersFromQuestion(question);
  return { ...v, tone, ...(matters ? { matters } : {}) };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * Branch 3: the verdict from the computed assessment (area-schools.js assessArea). The headline gives the COUNTS, not the depth word:
 * "strong" in the scorecard means three or more, which is a fair rating of a choice but over-sells "4 of 23 primaries".
 * @param {object} a  the assessment
 * @param {string} question
 */
export function areaVerdict(a, question) {
  const p = a.primary.rating, s = a.secondary.rating;
  const pOpen = a.primary.open.length, sOpen = a.secondary.open.length;
  const pAll = a.primary.all.length, sAll = a.secondary.all.length;
  // a phase with no school within a mile: say what was found further out (nothing is "weak" for being absent)
  const further = (ph, label) => {
    const f = ph.furtherOut ?? { searched: false, all: [], open: [] };
    if (!f.searched) return `no state ${label} within a mile`;
    return f.all.length ? `no state ${label} within a mile (${f.open.length} of ${f.all.length} within 3 miles are well-rated and open to any child)` : `no state ${label} within 3 miles`;
  };
  const secondary = !sAll ? `, and ${further(a.secondary, 'secondary')}`
    : sOpen === 0 ? ', but no well-rated state secondary open to any child'
    : sOpen === 1 ? ', but only 1 well-rated state secondary open to any child'
    : `, and ${sOpen} well-rated state secondaries`;
  const base = !pAll && !sAll ? `No state primary or secondary school within a mile${(a.primary.furtherOut?.searched || a.secondary.furtherOut?.searched) ? ` (${(a.primary.furtherOut?.all.length ?? 0) + (a.secondary.furtherOut?.all.length ?? 0) ? 'the nearest are listed further out' : 'none found within 3 miles either'})` : ''}`
    : !pAll ? `${further(a.primary, 'primary')[0].toUpperCase()}${further(a.primary, 'primary').slice(1)}${secondary}`
    : pOpen === 0 ? `No well-rated state primary open to any child within a mile${secondary}`
    : `${plural(pOpen, 'well-rated state primary', 'well-rated state primaries')} within a mile${secondary}`;
  // strong schools with entry criteria are not "open to any child", but a parent who can qualify wants to know (Kingston's Tiffin School):
  // selective ones are named (they come first), faith ones are counted
  const entry = a.restrictedAll ?? [];
  const selective = entry.filter(r => (r.restrictions ?? []).some(x => /selective/i.test(x)));
  const others = entry.length - selective.length;
  const kinds = (others === 1 ? '1 faith or single-sex school' : `${others} faith or single-sex schools`);
  const named = selective.slice(0, 2).map(r => `${r.name} (${r.restrictions.join(', ')})`).join(' and ');
  const extra = selective.length > 2 ? ` and ${selective.length - 2} more selective` : '';
  const headline = !entry.length ? base
    : selective.length ? `${base}; plus ${named}${extra}, strong but entry is by test${others ? `, and ${kinds}` : ''}`
    : `${base}; plus ${kinds} with entry criteria, such as ${entry[0].name} (${entry[0].restrictions.join(', ')})`;
  const reason = pAll || sAll
    ? `Of ${pAll} state primaries and ${sAll} state secondaries within a mile, ${pOpen} and ${sOpen} are Strong or Good on inspection and results and open to any child.`
    : 'No state school was found within a mile, so there is nothing to rate close by.';
  // the colour comes from the phases that can be rated (an absent phase is not a weakness); with none rated there is no colour verdict
  const rated = [p, s].filter(x => x && x !== 'unknown');
  const tone = !rated.length ? 'neutral' : rated.includes('weak') ? 'caution' : rated.every(x => x === 'strong' || x === 'good') ? 'good' : 'mixed';
  const matters = mattersFromQuestion(question);
  return { headline, reason, tone, ...(matters ? { matters } : {}) };
}

/** True if the words and the colour disagree (an upbeat headline on a caution bar, or the reverse). For logging, not for rewriting. */
export function verdictToneMismatch(v) {
  if (!v?.headline) return false;
  const up = /\b(strong|excellent|outstanding|great|best|thriv|well[- ]run)\w*/i, down = /\b(poor|weak|avoid|not a good|struggl|concern|worrying)\w*/i;
  return (v.tone === 'caution' && up.test(v.headline) && !down.test(v.headline)) || (v.tone === 'good' && down.test(v.headline) && !up.test(v.headline));
}
