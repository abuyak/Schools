/**
 * ACCEPTANCE: the answer never speaks as "I" or "we" (feedback ticket z8HkCRTm, owner 2026-12-07:
 * "Remove first person from the model output (all branches) ... always respond in 3rd person").
 *
 * Two parts: (1) the model is told so in EVERY request, on every branch and in both calls; (2) the fixed wording our own code writes
 * (not found, place not found, stations) is itself third person. Real model output is not scripted here: the instruction is the lever.
 */
import { runScenario } from '../support/run-scenario.js';
import { VOICE_RULE, schoolNotFoundResult } from '../../index.js';
import { NEEDS_POSTCODE } from '../../place-lookup.js';

const SLOW = 120_000;
const FIRST_PERSON = /\b(I|I'm|I've|I'd|I'll|me|my|we|we're|we've|our|ours|us)\b/;

describe('the voice rule reaches the model', () => {
  test('the rule itself says third person and gives examples of what to write instead', () => {
    expect(VOICE_RULE).toMatch(/third person/i);
    expect(VOICE_RULE).toMatch(/No figure was found/);
    expect(VOICE_RULE).toMatch(/never "I could not find"/);
  });

  test.each([
    ['b1-redriff-primary', 'branch 1'],
    ['b2-caterham-vs-ucs', 'branch 2'],
    ['b3-se16-area', 'branch 3'],
  ])('%s (%s): every request to the model carries the rule', async (name) => {
    const r = await runScenario(name);
    expect(r.modelPayloads.length).toBeGreaterThan(0);
    for (const p of r.modelPayloads) expect(String(p.instructions)).toContain('Voice: write in the third person');
  }, SLOW);

  test('a branch that is switched off is refused before any model call, so there is no request to carry the rule', async () => {
    const r = await runScenario('b3-se16-area', { bodyExtras: {}, env: { FEATURES: 'branch.3:off' } });
    expect(r.modelPayloads ?? []).toEqual([]);
  }, SLOW);
});

describe('the fixed wording our own code writes is third person', () => {
  test('school not found: the register did not answer / no match', () => {
    for (const registerDown of [true, false]) {
      const r = schoolNotFoundResult([{ input: 'Fortismer School', lookupOutcome: registerDown ? { fetchFailed: true } : {} }]);
      expect(r.reason).toBe(registerDown ? 'register_unavailable' : 'no_match');
      const text = [r.title, r.summary, ...(r.sections ?? []).map(s => s.body)].join('\n');
      expect(text).not.toMatch(FIRST_PERSON);
    }
  });
  test('place not found', () => {
    expect(`${NEEDS_POSTCODE.title} ${NEEDS_POSTCODE.summary}`).not.toMatch(FIRST_PERSON);
  });
});
