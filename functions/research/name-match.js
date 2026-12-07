/**
 * Matching school names that are typed by hand: plain quotes, the words that tell one school from another, and how alike
 * two words are (typos, "Mary"/"Mary's"). Used by the GIAS lookup (govuk.js) and the "Did you mean" suggester
 * (school-suggest.js). No imports, so it can be used (and tested) without the large govuk.js.
 */

/** Words that say what KIND of school it is, not which one ("Primary", "Academy", "Boys"). */
export const SCHOOL_WORDS = new Set([
  'school','college','academy','grammar','primary','secondary','prep',
  'preparatory','infant','junior','senior','high','upper','lower','middle',
  'foundation','nursery','convent','sixth','form','free','state',
  'independent','private','maintained','voluntary','community','trust',
  'co-ed','coeducational','mixed','boys','girls','single','selective',
  'non-selective','toddler','sen','send','ehc','fsm','eal','pupil','pupils','ofsted',
]);

/** Curly quotes (what a phone types) to plain ones, so "Mary’s" is the same word as "Mary's" everywhere. */
export function plainQuotes(text) {
  return String(text ?? '').replace(/[\u2018\u2019\u201A\u201B\u02BC\u2032\u0060\u00B4]/g, "'").replace(/[\u201C\u201D\u201E]/g, '"');
}

/** The question without the "What matters to me: ..." sentence the page adds: that is about the child, never a school name. */
export function withoutMatters(question) {
  return String(question ?? '').replace(/\s*\bWhat matters to me:[\s\S]*$/i, '').trim();
}

const editDistance = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
  {
    d[i][j] = Math.min(d[i-1][j] + 1, d[i][j-1] + 1, d[i-1][j-1] + (a[i-1] === b[j-1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i-1] === b[j-2] && a[i-2] === b[j-1]) d[i][j] = Math.min(d[i][j], d[i-2][j-2] + 1);   // two letters swapped is one slip ("mickelfield")
  }
  return d[a.length][b.length];
};

/**
 * How alike two words are, 0 to 1: equal 1, one the start of the other (4+ letters, the closer in length the higher, 0.68 to 0.9),
 * one letter apart (5+ letters) 0.85, two letters apart (5+ letters) 0.7, otherwise 0.
 */
export function wordSimilarity(a, b) {
  const x = plainQuotes(a).toLowerCase().replace(/[^a-z0-9]/g, '');
  const y = plainQuotes(b).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!x || !y) return 0;
  if (x === y) return 1;
  const shortest = Math.min(x.length, y.length);
  if (shortest >= 4 && (x.startsWith(y) || y.startsWith(x))) return 0.5 + 0.4 * (shortest / Math.max(x.length, y.length));   // "marys" for "mary" 0.82; "fortis" for "fortismer" 0.77
  if (shortest < 5 || Math.abs(x.length - y.length) > 2) return 0;
  const d = editDistance(x, y);
  return d === 1 ? 0.85 : d === 2 ? 0.7 : 0;
}

/** Two words that are plausibly the same one (a typo apart, or "Mary"/"Mary's"). */
export function sameWord(a, b) { return wordSimilarity(a, b) > 0; }

/** The words of a school name that tell it apart from other schools (no kind-of-school words, no "the"/"of"). */
export function distinctiveWords(name) {
  return plainQuotes(name).toLowerCase().replace(/'/g, '').split(/[^a-z0-9]+/)
    .filter(w => w.length >= 3 && !SCHOOL_WORDS.has(w) && !/^(the|and|for|of)$/.test(w));
}

/**
 * The school name box is for a school's name, but visitors type a sentence into it ("Tell me about Fortismere School",
 * "Is Reigate Grammar any good?"). Take off the request wrapped around the name; leave the name alone when there is no such wrapper.
 */
const LEAD_INS = /^(?:(?:please\s+)?(?:can you\s+|could you\s+)?(?:tell me (?:all )?about|tell me more about|what(?:'s| is| are) (?:the )?(?:\w+ )?(?:about|like at)|what about|how (?:good|is|are)(?: is| are)?|is|are|evaluate|review|assess|check|look up|find|research|information (?:on|about)|info (?:on|about)|about|show me))\s+/i;
const TAIL_INS = /\s+(?:any good|good|a good school|worth (?:it|considering)|ok(?:ay)?|like)\s*\??$|\s*[?.!]+$/i;
export function cleanTypedName(text) {
  let n = plainQuotes(String(text ?? '')).replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 3; i++) {
    const before = n;
    n = n.replace(LEAD_INS, '').replace(TAIL_INS, '').trim();
    if (n === before) break;
  }
  return n || plainQuotes(String(text ?? '')).replace(/\s+/g, ' ').trim();
}
