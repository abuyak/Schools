/**
 * ACCEPTANCE: the paywall split, through the real handler (paywall.js).
 *   free answer = government lookups + the small summary call + the tables built by code, and NO big research call;
 *   the full research runs only on a valid unlock.
 * "What the model was sent" is read from modelPayloads: the free answer must contain ONE call, with no web-search tool.
 */
import { runScenario } from '../support/run-scenario.js';
import { flagTest } from '../support/flag-test.js';
import { isPaidSection } from '../../section-titles.js';

const SLOW = 120_000;
const KEY = 'test-admin-key';
const ON = { ADMIN_KEY: KEY, FEATURES: 'platform.paywall:on' };
const ON_TEST_UNLOCK = { ADMIN_KEY: KEY, FEATURES: 'platform.paywall:on,platform.paywall_test_unlock:on' };
const hasWebSearch = (p) => Array.isArray(p.tools) && p.tools.some(t => t.type === 'web_search');
const headings = (r) => (r.body.sections ?? []).map(s => s.heading);
const paidIn = (r) => (r.body.sections ?? []).filter(s => isPaidSection(s.heading));
const researchLog = (r) => r.logs.filter(l => l.event === 'research_request').at(-1);

describe('Branch 1: the free answer', () => {
  flagTest('platform.paywall', 'on', 'Branch 1 runs the government lookups and ONE small model call (no web search), and returns the header, the official-record tables and the unlock', async () => {
    const r = await runScenario('b1-redriff-primary', { env: ON });
    expect(r.statusCode).toBe(200);
    expect(r.body.status).toBe('completed');
    expect(r.body.free).toBe(true);
    expect(r.modelPayloads).toHaveLength(1);                          // the small call only
    expect(r.modelPayloads.some(hasWebSearch)).toBe(false);           // the expensive tool is not in any request
    expect(r.body.title).toBeTruthy();
    expect(r.body.summary).toBeTruthy();
    expect(r.body.scorecard.length).toBeGreaterThan(0);
    expect(headings(r)).toEqual(expect.arrayContaining(['A2. Inspection Outcomes', 'A3. Academic Performance']));
    expect(paidIn(r)).toEqual([]);                                    // nothing the model writes from research is in it
    expect(headings(r).some(h => /^(B|C)\d/.test(h))).toBe(false);
    expect(r.body.premiumPoints.length).toBeGreaterThan(0);
    expect(r.body.unlock.token).toMatch(/^v1\./);
    expect(r.body.unlock.available).toBe(false);                      // the test unlock is off
    expect(r.body.gate.note).toMatch(/not on sale/i);
    expect(researchLog(r).tier).toBe('free');
  }, SLOW);

  flagTest('platform.paywall', 'off', 'Branch 1 is the full answer, as before: two model calls, the second with web search, and no unlock offered', async () => {
    const r = await runScenario('b1-redriff-primary', { env: { ADMIN_KEY: KEY, FEATURES: undefined } });
    expect(r.body.free).toBeUndefined();
    expect(r.body.unlock).toBeUndefined();
    expect(r.modelPayloads).toHaveLength(2);
    expect(r.modelPayloads.filter(hasWebSearch)).toHaveLength(1);
    expect(paidIn(r).length).toBeGreaterThan(0);
    expect(researchLog(r).tier).toBeUndefined();
  }, SLOW);

  test('the free answer is a true subset of the full one: every free section is in the full answer unchanged', async () => {
    const free = await runScenario('b1-redriff-primary', { env: ON });
    const full = await runScenario('b1-redriff-primary', { env: { ADMIN_KEY: KEY, FEATURES: undefined } });
    for (const s of free.body.sections) {
      // the free answer's "Official Sources" becomes the first AREA of the full answer's ONE "Sources" section (mergeSourceSections)
      if (s.heading === 'Official Sources') {
        const merged = full.body.sections.find(x => /^(?:C\d+\.\s*)?Sources$/.test(x.heading));
        expect(merged?.body).toContain(s.body);
        continue;
      }
      const same = full.body.sections.find(x => x.heading === s.heading);
      expect([s.heading, same?.body]).toEqual([s.heading, s.body]);
    }
  }, SLOW);

  test('without an ADMIN_KEY no token can be signed: the free answer offers no unlock (it fails closed)', async () => {
    const r = await runScenario('b1-redriff-primary', { env: { ADMIN_KEY: undefined, FEATURES: 'platform.paywall:on,platform.paywall_test_unlock:on' } });
    expect(r.body.free).toBe(true);
    expect(r.body.unlock).toBeUndefined();
  }, SLOW);

  test('an admin-keyed request is never limited to the free answer (smoke tests and evals need the whole thing)', async () => {
    const r = await runScenario('b1-redriff-primary', { env: ON, bodyExtras: { _adminKey: KEY } });
    expect(r.body.free).toBeUndefined();
    expect(r.modelPayloads).toHaveLength(2);
    expect(paidIn(r).length).toBeGreaterThan(0);
  }, SLOW);
});

describe('Branch 1: the unlock', () => {
  flagTest('platform.paywall_test_unlock', 'on', 'a valid token for the same question runs the full pipeline: the research call with web search, and the paid sections', async () => {
    const free = await runScenario('b1-redriff-primary', { env: ON_TEST_UNLOCK });
    expect(free.body.unlock.available).toBe(true);
    expect(free.body.gate.note).toMatch(/test site/i);
    const r = await runScenario('b1-redriff-primary', { env: ON_TEST_UNLOCK, bodyExtras: { _unlock: free.body.unlock.token } });
    expect(r.statusCode).toBe(200);
    expect(r.body.free).toBeUndefined();
    expect(r.modelPayloads.filter(hasWebSearch)).toHaveLength(1);
    expect(paidIn(r).length).toBeGreaterThan(0);
    expect(headings(r)).toEqual(expect.arrayContaining(['A2. Inspection Outcomes', 'B1. Pupil Experience']));
    expect(researchLog(r).tier).toBe('unlock');
  }, SLOW);

  flagTest('platform.paywall_test_unlock', 'off', 'with the test unlock off a token buys nothing: 403, and no lookup and no model call at all', async () => {
    const free = await runScenario('b1-redriff-primary', { env: ON_TEST_UNLOCK });
    const r = await runScenario('b1-redriff-primary', { env: ON, bodyExtras: { _unlock: free.body.unlock.token } });
    expect(r.statusCode).toBe(403);
    expect(r.body.status).toBe('unlock_unavailable');
    expect(r.modelPayloads).toHaveLength(0);
    expect(r.requested).toEqual([]);
  }, SLOW);

  test('a token for ANOTHER question, a tampered token, a token for another branch and rubbish are all refused before any work', async () => {
    const free = await runScenario('b1-redriff-primary', { env: ON_TEST_UNLOCK });
    const token = free.body.unlock.token;
    const other = await runScenario('b1-reigate-secondary', { env: ON_TEST_UNLOCK, bodyExtras: { _unlock: token } });
    const [v, payload, sig] = token.split('.');
    const tampered = await runScenario('b1-redriff-primary', { env: ON_TEST_UNLOCK, bodyExtras: { _unlock: `${v}.${payload}.${sig.slice(0, -2)}AA` } });
    const wrongBranch = await runScenario('b2-redriff-vs-reigate', { env: ON_TEST_UNLOCK, bodyExtras: { _unlock: token } });
    const rubbish = await runScenario('b1-redriff-primary', { env: ON_TEST_UNLOCK, bodyExtras: { _unlock: 'not-a-token' } });
    for (const r of [other, tampered, wrongBranch, rubbish]) {
      expect(r.statusCode).toBe(403);
      expect(r.body.status).toBe('unlock_invalid');
      expect(r.modelPayloads).toHaveLength(0);
      expect(r.body.sections).toBeUndefined();
    }
  }, SLOW);
});

describe('Branch 2: free and unlock', () => {
  test('free: the comparison header and the official-record tables, one small call, no web search; unlock: the full comparison', async () => {
    const free = await runScenario('b2-redriff-vs-reigate', { env: ON_TEST_UNLOCK });
    expect(free.body.free).toBe(true);
    expect(free.modelPayloads).toHaveLength(1);
    expect(free.modelPayloads.some(hasWebSearch)).toBe(false);
    expect(free.body.sections.length).toBeGreaterThan(0);              // the tables built by code
    expect(paidIn(free)).toEqual([]);
    expect(free.body.premiumPoints.length).toBeGreaterThan(0);
    const full = await runScenario('b2-redriff-vs-reigate', { env: ON_TEST_UNLOCK, bodyExtras: { _unlock: free.body.unlock.token } });
    expect(full.body.free).toBeUndefined();
    expect(full.modelPayloads.filter(hasWebSearch)).toHaveLength(1);
    expect(paidIn(full).length).toBeGreaterThan(0);
    for (const s of free.body.sections) expect(full.body.sections.map(x => x.heading.replace(/^(?:C\d+\.\s*)?Sources$/, 'Official Sources'))).toContain(s.heading);   // the full answer has ONE Sources section that holds the official list
  }, SLOW);
});

describe('the fake door', () => {
  flagTest('platform.paywall_fake_door', 'on', 'every paywalled branch\'s free answer carries the three offers; nothing else changes (still one small call, nothing sold)', async () => {
    for (const name of ['b1-redriff-primary', 'b2-redriff-vs-reigate', 'b3-se16-area']) {
      const r = await runScenario(name, { env: { ADMIN_KEY: KEY, FEATURES: 'platform.paywall:on,platform.paywall_fake_door:on' } });
      expect([name, r.body.free]).toEqual([name, true]);
      expect([name, r.body.options.map(o => o.id)]).toEqual([name, ['single', 'pack5', 'pack40']]);
      expect(r.body.options.map(o => o.price)).toEqual(['£1', '£4', '£15']);
      expect(r.body.unlock.available).toBe(false);                        // an offer is not an unlock: nothing can be bought or opened
      expect(r.body.gate.note).toMatch(/Nothing is charged/);
      expect(r.modelPayloads.some(hasWebSearch)).toBe(false);
    }
  }, SLOW);

  flagTest('platform.paywall_fake_door', 'off', 'no offers in the free answer', async () => {
    const r = await runScenario('b1-redriff-primary', { env: ON });
    expect(r.body.free).toBe(true);
    expect(r.body.options).toBeUndefined();
  }, SLOW);

  test('the fake door does nothing without the paywall (it is a child of platform.paywall)', async () => {
    const r = await runScenario('b1-redriff-primary', { env: { ADMIN_KEY: KEY, FEATURES: 'platform.paywall_fake_door:on' } });
    expect(r.body.free).toBeUndefined();
    expect(r.body.options).toBeUndefined();
    expect(r.modelPayloads).toHaveLength(2);
  }, SLOW);
});

describe('Branch 3: free and unlock', () => {
  flagTest('platform.paywall', 'on', 'Branch 3: ONE small call with no web search and no tool use; the tables built by code; the same computed header as the full answer; no model-written section', async () => {
    const free = await runScenario('b3-se16-area', { env: ON_TEST_UNLOCK });
    const full = await runScenario('b3-se16-area', { env: { ADMIN_KEY: KEY, FEATURES: undefined } });
    expect(free.statusCode).toBe(200);
    expect(free.body.free).toBe(true);
    expect(free.modelPayloads).toHaveLength(1);
    expect(free.modelPayloads[0].tool_choice).toBe('none');
    expect(free.modelPayloads.some(hasWebSearch)).toBe(false);
    expect(free.modelPayloads[0].instructions).toMatch(/Do not search the web/);
    expect(free.modelPayloads[0].instructions).not.toMatch(/Prompt Branch 3/);                    // the big prompt is not sent
    expect(free.modelPayloads[0].instructions).toMatch(/Nearby Schools|schools table/i);          // but the data is
    expect(free.body.title).toBeTruthy();
    expect(free.body.summary).toBeTruthy();
    expect(free.body.scorecard).toEqual(full.body.scorecard);                                      // computed from the table, the same
    expect(free.body.verdict).toEqual(full.body.verdict);
    expect(headings(free)).toEqual(expect.arrayContaining(['A2. Nearby Schools', 'A3. Where to look first']));
    expect(headings(free).some(h => /^B\d\./.test(h))).toBe(false);                                // the area figures are held back (platform.paywall_free_area_figures, off by default)
    expect(paidIn(free)).toEqual([]);
    expect(headings(free).some(h => /^A1\./.test(h))).toBe(false);                                // no model-written Direct Answer section: the summary is the short answer
    expect(headings(free)).toContain('C4. Sources');
    expect(free.body.premiumPoints.length).toBeGreaterThan(0);
    expect(free.body.unlock.token).toMatch(/^v1\./);
    expect(researchLog(free).tier).toBe('free');
    for (const sec of free.body.sections) {                                                        // a true subset: every free section is in the full answer
      const same = full.body.sections.find(x => x.heading === sec.heading);
      if (sec.heading !== 'C4. Sources') expect([sec.heading, same?.body]).toEqual([sec.heading, sec.body]);
    }
  }, SLOW);

  flagTest('platform.paywall', 'off', 'Branch 3 is the full answer as before: one big call (the area scenario has no web search by default) with the model-written sections', async () => {
    const r = await runScenario('b3-se16-area', { env: { ADMIN_KEY: KEY, FEATURES: undefined } });
    expect(r.body.free).toBeUndefined();
    expect(r.modelPayloads.length).toBeGreaterThanOrEqual(1);
    expect(paidIn(r).length).toBeGreaterThan(0);
  }, SLOW);

  flagTest('platform.paywall_test_unlock', 'on', 'Branch 3: a valid token runs the full single call and returns the paid sections too', async () => {
    const free = await runScenario('b3-se16-area', { env: ON_TEST_UNLOCK });
    const r = await runScenario('b3-se16-area', { env: ON_TEST_UNLOCK, bodyExtras: { _unlock: free.body.unlock.token } });
    expect(r.statusCode).toBe(200);
    expect(r.body.free).toBeUndefined();
    expect(paidIn(r).length).toBeGreaterThan(0);
    expect(headings(r)).toEqual(expect.arrayContaining(['A2. Nearby Schools', 'A4. Area Strengths & Weaknesses']));
    expect(researchLog(r).tier).toBe('unlock');
  }, SLOW);
});

describe('Branch 3: the area figures are held back from the free answer', () => {
  flagTest('platform.paywall_free_area_figures', 'off', 'by default the free answer has the schools table and the shortlist, not Area Profile, Crime & Safety, Housing or Connectivity; it names them as held back; the unlock brings them', async () => {
    const free = await runScenario('b3-se16-area', { env: ON_TEST_UNLOCK });
    const full = await runScenario('b3-se16-area', { env: ON_TEST_UNLOCK, bodyExtras: { _unlock: free.body.unlock.token } });
    expect(headings(free)).toEqual(expect.arrayContaining(['A2. Nearby Schools', 'A3. Where to look first', 'C4. Sources']));
    for (const h of ['B1. Area Profile', 'B2. Crime & Safety', 'B3. Housing', 'B4. Connectivity']) expect(headings(free)).not.toContain(h);
    expect(free.body.locked).toEqual(['Area Profile', 'Crime & Safety', 'Housing', 'Connectivity']);
    // none of the held-back sections' text is anywhere in the free response (their headings or the start of their bodies)
    const freeText = JSON.stringify(free.body);
    for (const h of ['B1. Area Profile', 'B2. Crime & Safety', 'B3. Housing', 'B4. Connectivity']) {
      const sec = full.body.sections.find(x => x.heading === h);
      expect([h, !!sec]).toEqual([h, true]);
      expect([h, freeText.includes(sec.body.slice(0, 60))]).toEqual([h, false]);
    }
    expect(headings(full)).toEqual(expect.arrayContaining(['B1. Area Profile', 'B2. Crime & Safety', 'B3. Housing', 'B4. Connectivity']));
    expect(full.body.locked).toBeUndefined();
  }, SLOW);

  flagTest('platform.paywall_free_area_figures', 'on', 'the area figures stay in the free answer, and nothing is listed as held back', async () => {
    const free = await runScenario('b3-se16-area', { env: { ADMIN_KEY: KEY, FEATURES: 'platform.paywall:on,platform.paywall_free_area_figures:on' } });
    expect(free.body.free).toBe(true);
    expect(headings(free)).toEqual(expect.arrayContaining(['B1. Area Profile', 'B2. Crime & Safety', 'B3. Housing', 'B4. Connectivity']));
    expect(free.body.locked).toBeUndefined();
  }, SLOW);

  test('Branches 1 and 2 keep every table free until the owner decides', async () => {
    for (const name of ['b1-redriff-primary', 'b2-redriff-vs-reigate']) {
      const r = await runScenario(name, { env: ON });
      expect([name, r.body.locked]).toEqual([name, undefined]);
    }
  }, SLOW);
});

describe('what the paywall leaves alone', () => {
  test('Branch 4 is not paywalled yet: the full answer even with the paywall on', async () => {
    const r = await runScenario('b4-southwark-backup', { env: { ADMIN_KEY: KEY, FEATURES: 'branch.4:on,platform.paywall:on' } });
    expect(r.body.free).toBeUndefined();
    expect(r.body.unlock).toBeUndefined();
    expect(r.body.sections.length).toBeGreaterThan(0);
  }, SLOW);
});
