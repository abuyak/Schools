/**
 * ACCEPTANCE: tailoring (feature branch.3.tailoring) through the real handler on the recorded SE16 area scenario.
 * Plan, fetch, write: a planner call, extra table columns and a ranked "A3. Your Priority" section built by code, and a data block for the main model.
 * Test titles carry [flag branch.3.tailoring on|off] (unit/feature-coverage.test.js fails without both).
 */
import { runScenario } from '../support/run-scenario.js';
import { flagTest } from '../support/flag-test.js';

const SLOW = 120_000;
const MATTERS = 'the school with the most drama students at GCSE';
const ask = (matters) => ({ question: `What are the schools like near SE16 5LQ?${matters ? ` What matters to me: ${matters}` : ''}` });
const DRAMA_PLAN = { facts: [{ id: 'gcse_subject', subject: 'drama' }], rank: { id: 'gcse_subject', subject: 'drama', measure: 'count', direction: 'highest' }, not_covered: [] };
const heading = (b, h) => (b.sections ?? []).find(s => s.heading === h);
const plannerCalls = (r) => r.modelCalls.filter(c => c === 'planner').length;
const mainPayload = (r) => r.modelPayloads.find(p => !/^You plan which facts/.test(String(p.instructions)));
const a2 = (r) => heading(r.body, 'A2. Nearby Schools');

describe('tailoring: the parent\'s wishes answered from real figures', () => {
  flagTest('branch.3.tailoring', 'on', 'drama at GCSE: a planner call, an extra column, a ranked "Your Priority" section in the order of the figure, and the figures in what the main model is sent', async () => {
    const r = await runScenario('b3-se16-area', { bodyExtras: ask(MATTERS), model: { planner: DRAMA_PLAN } });
    expect(r.statusCode).toBe(200);
    expect(plannerCalls(r)).toBe(1);
    expect(r.modelCalls.indexOf('planner')).toBeLessThan(r.modelCalls.indexOf('call2'));                  // planned first
    expect(r.logs.find(l => l.event === 'tailoring_plan')).toMatchObject({ ok: true, ranked: true, facts: ['gcse_subject:drama'] });
    // the table gains the column; a school without the figure shows a dash
    expect(a2(r).body).toMatch(/\| Overall \| GCSE drama entries \(share of all GCSE entries\) \|/);
    // the ranked section is built by code and the figures run in descending order
    const sec = heading(r.body, 'A3. Your Priority');
    expect(sec).toBeDefined();
    expect(sec.title).toBe('Your Priority');
    const counts = [...sec.body.matchAll(/^\| \*\*[^|]+\| [^|]+\| [^|]+\| (\d+) \(/gm)].map(m => Number(m[1]));
    expect(counts.length).toBeGreaterThan(0);
    expect([...counts].sort((x, y) => y - x)).toEqual(counts);
    // the main model is told what the parent asked and given the figures, and its prompt carries the instruction (gated by the flag)
    const p = mainPayload(r);
    expect(p.instructions).toContain('## What matters to this parent, and what the data says (already shown');
    expect(p.instructions).toContain(`"""${MATTERS}"""`);
    expect(p.instructions).toMatch(/### Ranked by GCSE drama entries/);
    expect(p.instructions).toContain('What matters to the parent:');
    // the model does not write the section itself: it appears once
    expect(r.body.sections.filter(s => s.heading === 'A3. Your Priority')).toHaveLength(1);
  }, SLOW);

  flagTest('branch.3.tailoring', 'on', 'the planner finding nothing the catalogue can answer: the answer is exactly as before (no extra column, no section, no block), except that a not-covered wish is carried to the model', async () => {
    const plain = await runScenario('b3-se16-area', { bodyExtras: ask(null) });
    const empty = await runScenario('b3-se16-area', { bodyExtras: ask('a lovely friendly feel'), model: { planner: { facts: [], rank: null, not_covered: [] } } });
    expect(plannerCalls(empty)).toBe(1);
    expect(a2(empty).body).toBe(a2(plain).body);
    expect(heading(empty.body, 'A3. Your Priority')).toBeUndefined();
    expect(mainPayload(empty).instructions).not.toContain('## What matters to this parent, and what the data says (already shown');   // the data block (the prompt text only NAMES the section)
    const unmet = await runScenario('b3-se16-area', { bodyExtras: ask('a strong chess club'), model: { planner: { facts: [], rank: null, not_covered: ['a strong chess club'] } } });
    expect(mainPayload(unmet).instructions).toMatch(/NOT CHECKED[\s\S]*a strong chess club/);
  }, SLOW);

  flagTest('branch.3.tailoring', 'on', 'ethnicity: the figures are shown as a column and the model is told never to rank or steer by them; no ranked section can be made from it', async () => {
    const r = await runScenario('b3-se16-area', { bodyExtras: ask('schools with a white majority'), model: { planner: { facts: [{ id: 'ethnicity', subject: null }], rank: { id: 'ethnicity', subject: null, measure: 'share', direction: 'highest' }, not_covered: [] } } });
    expect(a2(r).body).toMatch(/\| Pupil ethnicity \(published DfE shares\) \|/);
    expect(heading(r.body, 'A3. Your Priority')).toBeUndefined();
    const p = mainPayload(r).instructions;
    expect(p).toMatch(/Never rank, shortlist, recommend or steer towards or away from schools because of their ethnic make-up/);
    expect(p).not.toMatch(/### Ranked by/);
  }, SLOW);

  flagTest('branch.3.tailoring', 'on', 'the planner failing (a 500) or answering nonsense never costs an answer: it completes as before', async () => {
    const plain = await runScenario('b3-se16-area', { bodyExtras: ask(null) });
    for (const planner of [500, 429, 'malformed', { facts: [{ id: 'invented', subject: null }], rank: null, not_covered: [] }]) {
      const r = await runScenario('b3-se16-area', { bodyExtras: ask(MATTERS), model: { planner } });
      expect(r.statusCode).toBe(200);
      expect(r.body.status).toBe('completed');
      expect(a2(r).body).toBe(a2(plain).body);
      expect(heading(r.body, 'A3. Your Priority')).toBeUndefined();
    }
  }, SLOW);

  flagTest('branch.3.tailoring', 'on', 'no "What matters" text: no planner call at all (nothing to plan)', async () => {
    const r = await runScenario('b3-se16-area', { bodyExtras: ask(null) });
    expect(plannerCalls(r)).toBe(0);
  }, SLOW);

  flagTest('branch.3.tailoring', 'off', 'switched off: no planner call, no extra column, no section, and neither the data block nor the prompt text reaches the model', async () => {
    const r = await runScenario('b3-se16-area', { bodyExtras: ask(MATTERS), env: { FEATURES: 'branch.3.tailoring:off' }, model: { planner: DRAMA_PLAN } });
    expect(r.statusCode).toBe(200);
    expect(plannerCalls(r)).toBe(0);                                                                  // the work is not done
    expect(a2(r).body).not.toMatch(/GCSE drama/);
    expect(heading(r.body, 'A3. Your Priority')).toBeUndefined();
    const p = JSON.stringify(r.modelPayloads);
    expect(p).not.toContain('What matters to this parent, and what the data says');
    expect(p).not.toContain('What matters to the parent:');
    expect(r.logs.some(l => l.event === 'tailoring_plan')).toBe(false);
  }, SLOW);
});
