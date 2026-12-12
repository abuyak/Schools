/**
 * paywall.js: the free answer and the unlock (feature platform.paywall; docs/paywall-design.md).
 *
 * THE SPLIT. Before anyone pays, the server does only the cheap work: the government lookups, the small summary model call (no web search) and the
 * tables built by code. The expensive work (the big model call with web search, which writes every paid section) runs ONLY when the visitor
 * unlocks. Nothing paid exists before that, so there is nothing to hide, leak or copy.
 *
 * THE UNLOCK TOKEN. A free answer carries a signed token that names the branch and the question it was issued for. The unlock request sends it back
 * with the same question; the server checks the signature, the question, the branch and the age, then runs the full pipeline. The token is signed
 * with a key derived from ADMIN_KEY, which the page never sees. Without ADMIN_KEY no token can be made, so the free answer has no unlock (it fails
 * closed). Credits (one per report) come later and will record the token's id; today the unlock is a test-only free one (platform.paywall_test_unlock).
 *
 * Which branches are paywalled is listed here (Branches 1, 2 and 3; Branch 4 is left alone for now); admin-keyed requests are never limited to the free answer.
 */
import { createHmac, createHash, hkdfSync, randomBytes, timingSafeEqual } from 'crypto';
import { sectionTitle } from './section-titles.js';

/** Branches whose answer is split into free and unlocked. */
export const PAYWALLED_BRANCHES = new Set(['prompt_branch_1', 'prompt_branch_2', 'prompt_branch_3']);

/** A token is good for a day: long enough to read a free answer and decide, short enough that an old one cannot be kept for ever. */
export const UNLOCK_MAX_AGE_MS = 24 * 3600 * 1000;

/**
 * Sections built by CODE that are held back from the FREE answer (they come with the unlock), by branch, by the plain title the reader sees.
 * The owner's decision (2026-12-11) so far: Branch 3's area figures. Branches 1 and 2 keep all their tables free until the owner decides.
 * One list: change it here and the free answer, the "also in the full report" list and the tests follow.
 */
export const LOCKED_FREE_TITLES = {
  prompt_branch_3: new Set(['Area Profile', 'Crime & Safety', 'Housing', 'Connectivity']),
};

/** @returns {{shown: object[], locked: string[]}} the sections the free answer shows, and the titles of those held back (in order) */
export function splitLocked(branch, sections) {
  const lockedSet = LOCKED_FREE_TITLES[branch];
  if (!lockedSet) return { shown: sections, locked: [] };
  const shown = [], locked = [];
  for (const s of sections) {
    const t = sectionTitle(s?.heading ?? '');
    if (lockedSet.has(t)) locked.push(t); else shown.push(s);
  }
  return { shown, locked };
}

/** What the full report adds, in the reader's words (shown under the free answer). One list per branch. */
export const PREMIUM_POINTS = {
  // Written from what the full reports really contain (a critical review of two real full reports, 2026-12-12): what we cannot find (parents' voices,
  // where pupils go next) is NOT promised, and a section that finds nothing is left out of the report.
  prompt_branch_1: [
    'A plain-English reading of every official figure: what stands out and what to watch',
    'Who thrives here, and who should look elsewhere',
    'What the school says about its clubs, music and sport',
    'Admissions: how to apply, the policy and the key dates, where we could find them',
    'Pros and cons, and your next steps',
  ],
  prompt_branch_3: [
    'A written reading of the area: its strengths and weaknesses',
    'Tradeoffs and risks for your family',
    'Your best next moves',
    'The ranked list and extra columns for the things you said matter',
  ],
  prompt_branch_2: [
    'A head-to-head verdict, and which child thrives where',
    'A plain-English reading of each school\'s official figures',
    'Admissions and key dates for each school, where we could find them',
    'The tradeoffs and your best next move',
  ],
};

/**
 * The offers shown by the fake door (feature platform.paywall_fake_door): ONE place for the prices (owner's decisions, 2026-12-10). `id` is what is counted.
 * Nothing is sold: the page says so plainly after a choice.
 */
export const PRICE_OPTIONS = [
  { id: 'single', title: '1 full report', price: '£1', note: '' },
  { id: 'pack5', title: '5 full reports', price: '£4', note: '80p each' },
  { id: 'pack40', title: '40 full reports', price: '£15', note: 'valid for 12 months' },
];

export const GATE_NOTE_FAKE_DOOR = 'Full reports are not on sale yet. Which would you buy? Nothing is charged.';
export const GATE_NOTE_NO_SALE = 'The full report is not on sale yet.';
export const GATE_NOTE_TEST = 'Test site: the unlock is free here.';

/** The signing key (32 bytes), or null when there is no ADMIN_KEY (then no token can be made or checked). */
function signingKey(env) {
  const secret = String(env.ADMIN_KEY ?? '');
  return secret ? Buffer.from(hkdfSync('sha256', secret, 'school-scanner', 'paywall-unlock-v1', 32)) : null;
}

/** Binds the token to the question without putting the question in it. */
const questionHash = (question) => createHash('sha256').update(String(question ?? '').trim()).digest('hex').slice(0, 24);

const b64 = (buf) => Buffer.from(buf).toString('base64url');

/** @returns {string|null} `v1.<payload>.<signature>`, or null when no key is configured */
export function signUnlock({ branch, question }, { env = process.env, now = Date.now() } = {}) {
  const key = signingKey(env);
  if (!key) return null;
  const payload = b64(JSON.stringify({ b: branch, q: questionHash(question), t: now, n: randomBytes(9).toString('base64url') }));
  const sig = b64(createHmac('sha256', key).update(`v1.${payload}`).digest());
  return `v1.${payload}.${sig}`;
}

/** @returns {{ok:true, id:string}|{ok:false, reason:'missing_key'|'malformed'|'bad_signature'|'wrong_answer'|'expired'}} */
export function checkUnlock(token, { branch, question }, { env = process.env, now = Date.now() } = {}) {
  const key = signingKey(env);
  if (!key) return { ok: false, reason: 'missing_key' };
  const parts = typeof token === 'string' ? token.split('.') : [];
  if (parts.length !== 3 || parts[0] !== 'v1' || token.length > 600) return { ok: false, reason: 'malformed' };
  const want = createHmac('sha256', key).update(`v1.${parts[1]}`).digest();
  let got;
  try { got = Buffer.from(parts[2], 'base64url'); } catch { return { ok: false, reason: 'malformed' }; }
  if (got.length !== want.length || !timingSafeEqual(got, want)) return { ok: false, reason: 'bad_signature' };
  let p;
  try { p = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); } catch { return { ok: false, reason: 'malformed' }; }
  if (p.b !== branch || p.q !== questionHash(question)) return { ok: false, reason: 'wrong_answer' };
  if (!Number.isFinite(p.t) || now - p.t > UNLOCK_MAX_AGE_MS || p.t > now + 60_000) return { ok: false, reason: 'expired' };
  return { ok: true, id: String(p.n ?? '') };
}

/**
 * What kind of run this request is.
 *   'full'   : no paywall for it (the flag is off, the branch is not paywalled, or the caller is admin)
 *   'free'   : the cheap answer only
 *   'unlock' : the full run, allowed by a valid token (and the test unlock being on)
 * @returns {{tier:'full'|'free'|'unlock'} | {tier:'refused', httpStatus:number, status:string, error:string}}
 */
export function paywallTier({ paywallOn, isAdmin, branch, token, question, testUnlockOn, env = process.env, now = Date.now() }) {
  if (!paywallOn || isAdmin || !PAYWALLED_BRANCHES.has(branch)) return { tier: 'full' };
  if (token === undefined || token === null || token === '') return { tier: 'free' };
  if (!testUnlockOn) return { tier: 'refused', httpStatus: 403, status: 'unlock_unavailable', error: 'The full report is not on sale yet.' };
  const c = checkUnlock(token, { branch, question }, { env, now });
  if (!c.ok) return { tier: 'refused', httpStatus: 403, status: 'unlock_invalid', error: c.reason === 'expired' ? 'That answer is too old to unlock. Please ask again.' : 'That unlock is not valid for this question.', reason: c.reason };
  return { tier: 'unlock', tokenId: c.id };
}

/**
 * The free answer's body: the header the cheap call wrote, the tables built by code, what the full report adds, and the unlock token.
 * `status` stays 'completed' (it is a finished answer, just a short one); `free: true` says it is the cheap one.
 */
export function freeAnswer({ branch, question, header, sections, testUnlockOn, fakeDoorOn, lockData = false, env = process.env, now = Date.now() }) {
  const token = signUnlock({ branch, question }, { env, now });
  const { shown, locked } = lockData ? splitLocked(branch, sections) : { shown: sections, locked: [] };
  return {
    status: 'completed',
    httpStatus: 200,
    free: true,
    title: header.title ?? '',
    summary: header.summary ?? '',
    scorecard: header.scorecard ?? [],
    ...(header.verdict ? { verdict: header.verdict } : {}),
    sections: shown,
    ...(locked.length ? { locked } : {}),
    premiumPoints: PREMIUM_POINTS[branch] ?? [],
    gate: { note: testUnlockOn ? GATE_NOTE_TEST : fakeDoorOn ? GATE_NOTE_FAKE_DOOR : GATE_NOTE_NO_SALE },
    ...(fakeDoorOn ? { options: PRICE_OPTIONS } : {}),
    ...(token ? { unlock: { token, available: Boolean(testUnlockOn) } } : {}),
  };
}
