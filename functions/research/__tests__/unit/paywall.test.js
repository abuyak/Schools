/** UNIT: the unlock token and the tier decision (paywall.js). */
import { signUnlock, checkUnlock, paywallTier, freeAnswer, PAYWALLED_BRANCHES, PREMIUM_POINTS, UNLOCK_MAX_AGE_MS, PRICE_OPTIONS, splitLocked, LOCKED_FREE_TITLES } from '../../paywall.js';

const env = { ADMIN_KEY: 'a-secret-key' };
const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);
const A = { branch: 'prompt_branch_1', question: 'Tell me about Redriff Primary School' };

describe('signUnlock / checkUnlock', () => {
  test('a fresh token is valid for the same branch and question, and carries no readable question', () => {
    const t = signUnlock(A, { env, now: NOW });
    expect(t).toMatch(/^v1\.[\w-]+\.[\w-]+$/);
    expect(Buffer.from(t.split('.')[1], 'base64url').toString()).not.toMatch(/Redriff/);
    expect(checkUnlock(t, A, { env, now: NOW + 1000 }).ok).toBe(true);
  });
  test('the question is compared after trimming, but any other change is refused', () => {
    const t = signUnlock(A, { env, now: NOW });
    expect(checkUnlock(t, { ...A, question: `  ${A.question}  ` }, { env, now: NOW }).ok).toBe(true);
    expect(checkUnlock(t, { ...A, question: 'Tell me about Reigate School' }, { env, now: NOW })).toMatchObject({ ok: false, reason: 'wrong_answer' });
    expect(checkUnlock(t, { ...A, branch: 'prompt_branch_2' }, { env, now: NOW })).toMatchObject({ ok: false, reason: 'wrong_answer' });
  });
  test('it expires after a day, and a token from the future is refused', () => {
    const t = signUnlock(A, { env, now: NOW });
    expect(checkUnlock(t, A, { env, now: NOW + UNLOCK_MAX_AGE_MS - 1000 }).ok).toBe(true);
    expect(checkUnlock(t, A, { env, now: NOW + UNLOCK_MAX_AGE_MS + 1000 })).toMatchObject({ ok: false, reason: 'expired' });
    expect(checkUnlock(t, A, { env, now: NOW - 10 * 60_000 })).toMatchObject({ ok: false, reason: 'expired' });
  });
  test('a signature made with another key, or a changed payload, is refused', () => {
    const t = signUnlock(A, { env, now: NOW });
    expect(checkUnlock(t, A, { env: { ADMIN_KEY: 'other' }, now: NOW })).toMatchObject({ ok: false, reason: 'bad_signature' });
    const [v, , sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ b: A.branch, q: 'x', t: NOW + 10 * UNLOCK_MAX_AGE_MS, n: 'z' })).toString('base64url');
    expect(checkUnlock(`${v}.${forged}.${sig}`, A, { env, now: NOW })).toMatchObject({ ok: false, reason: 'bad_signature' });
  });
  test('malformed input never throws', () => {
    for (const bad of [undefined, null, '', 'abc', 'v1.a', 'v2.a.b', 'v1.a.b.c', 42, {}, 'x'.repeat(2000)]) {
      expect(checkUnlock(bad, A, { env, now: NOW }).ok).toBe(false);
    }
  });
  test('no ADMIN_KEY: nothing can be signed or checked (fails closed)', () => {
    expect(signUnlock(A, { env: {}, now: NOW })).toBeNull();
    const t = signUnlock(A, { env, now: NOW });
    expect(checkUnlock(t, A, { env: {}, now: NOW })).toMatchObject({ ok: false, reason: 'missing_key' });
  });
  test('two tokens for the same answer differ (each has its own id)', () => {
    expect(signUnlock(A, { env, now: NOW })).not.toBe(signUnlock(A, { env, now: NOW }));
  });
});

describe('paywallTier', () => {
  const base = { paywallOn: true, isAdmin: false, branch: 'prompt_branch_1', question: A.question, testUnlockOn: true, env, now: NOW };
  test('off, admin, or a branch that is not paywalled: the full answer', () => {
    expect(paywallTier({ ...base, paywallOn: false }).tier).toBe('full');
    expect(paywallTier({ ...base, isAdmin: true }).tier).toBe('full');
    expect(paywallTier({ ...base, branch: 'prompt_branch_4' }).tier).toBe('full');
  });
  test('no token: free. A valid token with the test unlock on: unlock', () => {
    expect(paywallTier(base).tier).toBe('free');
    expect(paywallTier({ ...base, token: '' }).tier).toBe('free');
    const token = signUnlock(A, { env, now: NOW });
    expect(paywallTier({ ...base, token })).toMatchObject({ tier: 'unlock' });
  });
  test('a token with the test unlock off, or a bad token: refused with 403', () => {
    const token = signUnlock(A, { env, now: NOW });
    expect(paywallTier({ ...base, token, testUnlockOn: false })).toMatchObject({ tier: 'refused', httpStatus: 403, status: 'unlock_unavailable' });
    expect(paywallTier({ ...base, token: 'junk' })).toMatchObject({ tier: 'refused', httpStatus: 403, status: 'unlock_invalid' });
    expect(paywallTier({ ...base, token, now: NOW + 2 * UNLOCK_MAX_AGE_MS })).toMatchObject({ tier: 'refused', status: 'unlock_invalid', error: expect.stringMatching(/too old/) });
  });
});

describe('what the free answer says it is missing', () => {
  test('every paywalled branch has its list of what the full report adds', () => {
    for (const b of PAYWALLED_BRANCHES) expect(PREMIUM_POINTS[b]?.length).toBeGreaterThan(2);
  });
  test('freeAnswer: a finished answer marked free, with the token only when one can be signed', () => {
    const header = { title: 'T', summary: 'S', scorecard: [{ dimension: 'Inspection', rating: 'strong', note: 'n' }] };
    const a = freeAnswer({ branch: 'prompt_branch_1', question: 'q', header, sections: [], testUnlockOn: true, env, now: NOW });
    expect(a).toMatchObject({ status: 'completed', httpStatus: 200, free: true, title: 'T', unlock: { available: true } });
    expect(freeAnswer({ branch: 'prompt_branch_1', question: 'q', header, sections: [], testUnlockOn: false, env: {}, now: NOW }).unlock).toBeUndefined();
  });
});

describe('the fake door: the offers and what the free answer says about them', () => {
  const header = { title: 'T', summary: 'S', scorecard: [] };
  test('the offers are the owner\'s three prices, each with an id to count and a price to show', () => {
    expect(PRICE_OPTIONS.map(o => [o.id, o.price])).toEqual([['single', '£1'], ['pack5', '£4'], ['pack40', '£15']]);
    expect(new Set(PRICE_OPTIONS.map(o => o.id)).size).toBe(3);
    for (const o of PRICE_OPTIONS) expect(o.title).toBeTruthy();
  });
  test('with the fake door on, the free answer carries the offers and says nothing is on sale or charged; off, no offers', () => {
    const on = freeAnswer({ branch: 'prompt_branch_1', question: 'q', header, sections: [], testUnlockOn: false, fakeDoorOn: true, env, now: NOW });
    expect(on.options).toEqual(PRICE_OPTIONS);
    expect(on.gate.note).toMatch(/not on sale yet/i);
    expect(on.gate.note).toMatch(/Nothing is charged/i);
    const off = freeAnswer({ branch: 'prompt_branch_1', question: 'q', header, sections: [], testUnlockOn: false, fakeDoorOn: false, env, now: NOW });
    expect(off.options).toBeUndefined();
  });
});

describe('splitLocked: code-built sections held back from the free answer', () => {
  const secs = [{ heading: 'A2. Nearby Schools' }, { heading: 'A3. Where to look first' }, { heading: 'B1. Area Profile' }, { heading: 'B2. Crime & Safety' }, { heading: 'B3. Housing' }, { heading: 'B4. Connectivity' }, { heading: 'C4. Sources' }];
  test('Branch 3: the four area sections are held back, in order, and every other section stays', () => {
    const { shown, locked } = splitLocked('prompt_branch_3', secs);
    expect(locked).toEqual(['Area Profile', 'Crime & Safety', 'Housing', 'Connectivity']);
    expect(shown.map(s => s.heading)).toEqual(['A2. Nearby Schools', 'A3. Where to look first', 'C4. Sources']);
  });
  test('a branch with no list keeps everything; the list names only plain titles', () => {
    expect(splitLocked('prompt_branch_1', secs)).toEqual({ shown: secs, locked: [] });
    for (const set of Object.values(LOCKED_FREE_TITLES)) for (const t of set) expect(t).not.toMatch(/^[ABC]\d/);
  });
  test('freeAnswer holds them back only when asked to (lockData)', () => {
    const header = { title: 'T', summary: 'S', scorecard: [] };
    const on = freeAnswer({ branch: 'prompt_branch_3', question: 'q', header, sections: secs, lockData: true, env, now: NOW });
    expect(on.locked).toHaveLength(4); expect(on.sections).toHaveLength(3);
    const off = freeAnswer({ branch: 'prompt_branch_3', question: 'q', header, sections: secs, lockData: false, env, now: NOW });
    expect(off.locked).toBeUndefined(); expect(off.sections).toHaveLength(7);
  });
});
