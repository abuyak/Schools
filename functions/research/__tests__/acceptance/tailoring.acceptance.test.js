/**
 * ACCEPTANCE: tailoring (feature branch.3.tailoring) through the real handler on the recorded SE16 area scenario.
 * Plan, fetch, write: a planner call, extra table columns and a ranked "A3. Your Priority" section built by code, and a data block for the main model.
 * Test titles carry [flag branch.3.tailoring on|off] (unit/feature-coverage.test.js fails without both).
 */
import { runScenario } from '../support/run-scenario.js';
import { flagTest } from '../support/flag-test.js';
import { AI_SECTIONS } from '../support/fake-model.js';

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

// ── FREE or FULL (platform.paywall): the free answer is a true subset of the full one ─────────────────────────────
const OWNERS_SENTENCE = 'For your preference about white or white/other majority schools, the nearby schools table does not give school-level ethnicity data, so that fit cannot be checked here.';
const TRUE_CAVEAT = 'Admissions rules and oversubscription were not checked.';
const BOTH_PLAN = { facts: [{ id: 'gcse_subject', subject: 'drama' }, { id: 'ethnicity', subject: null }], rank: DRAMA_PLAN.rank, not_covered: ['a strong chess club'] };
// a model that says what the owner's Shoreditch answer said (in its summary AND in its direct answer)
const claimingModel = {
  planner: BOTH_PLAN,
  analysis: {
    title: 'Scripted title', summary: `This area is strong for state primary options. ${OWNERS_SENTENCE} ${TRUE_CAVEAT}`,
    scorecard: [{ dimension: 'Inspection', rating: 'strong', note: 'Top inspection grade.' }],
    sections: AI_SECTIONS.prompt_branch_3.map(h => ({ heading: h, body: h === 'A1. Direct Answer' ? `A strong area. ${OWNERS_SENTENCE}\n\n- ${OWNERS_SENTENCE}\n- ${TRUE_CAVEAT}` : `- Scripted text for ${h}.`, flag: 'none' })),
  },
};
const FREE = { FEATURES: 'platform.paywall:on' };
const textOf = (body) => JSON.stringify([body.summary, ...(body.sections ?? []).map(x => x.body)]);

describe('free and full answers to the same wishes', () => {
  flagTest('platform.paywall', 'on', 'FREE: no extra columns, no ranked list; the wishes are three code-written lines (headline, in the full report, not checked); the model is told what is withheld', async () => {
    const plain = await runScenario('b3-se16-area', { bodyExtras: ask(null) });
    const r = await runScenario('b3-se16-area', { bodyExtras: ask('the most drama at GCSE and a white majority'), env: FREE, model: claimingModel });
    expect(r.statusCode).toBe(200);
    expect(a2(r).body).toBe(a2(plain).body);                                           // the standard table, nothing added
    expect(heading(r.body, 'A3. Your Priority')).toBeUndefined();                      // the ranked list is the full report
    const w = heading(r.body, 'A3. Your Wishes');
    expect(w).toBeDefined();
    expect(w.title).toBe('Your Wishes');
    expect(w.body).toMatch(/\*\*Most GCSE drama entries\*\*: [^,]+, \d+ \(/);              // the headline: one school and its figure
    expect(w.body).toMatch(/Pupil ethnicity \(published DfE shares\)\*\*: in the full report\./);
    expect(w.body).toMatch(/\*\*Not checked\*\*: a strong chess club/);
    expect(w.body).not.toMatch(/cannot be checked|not provided|unavailable|not available/i);
    // what the model was sent: the free block, with the withheld facts named and no ethnic shares or other schools' figures
    const p = mainPayload(r).instructions;
    expect(p).toContain('FREE answer: a true subset of the full report');
    expect(p).toMatch(/IN THE FULL REPORT[\s\S]*Pupil ethnicity/);
    expect(p).not.toMatch(/### Ranked by/);
    expect(p).not.toMatch(/White \d+%/);
  }, SLOW);

  flagTest('platform.paywall', 'on', 'FREE: whatever the small call writes, a sentence saying a held fact "cannot be checked" is removed from its summary, and a true caveat stays (the free answer is the summary and the tables; there is no model-written section)', async () => {
    const freeModel = { ...claimingModel, quickTake: { title: 'Scripted title', summary: claimingModel.analysis.summary, scorecard: [] } };
    const r = await runScenario('b3-se16-area', { bodyExtras: ask('the most drama at GCSE and a white majority'), env: FREE, model: freeModel });
    const all = textOf(r.body);
    expect(all).not.toContain('cannot be checked here');
    expect(all).not.toContain('does not give school-level ethnicity data');
    expect(r.body.summary).toContain(TRUE_CAVEAT);                                     // a true caveat is never removed
    expect(r.body.sections.find(x => x.heading === 'A1. Direct Answer')).toBeUndefined();
    expect(r.logs.find(l => l.event === 'inability_claim_removed')).toMatchObject({ tier: 'free' });
    expect(r.logs.find(l => l.event === 'inability_claim_removed').count).toBeGreaterThanOrEqual(1);
  }, SLOW);

  flagTest('platform.paywall', 'off', 'FULL: the same claim is removed from the summary AND the Direct Answer section, and a true caveat stays in both', async () => {
    const r = await runScenario('b3-se16-area', { bodyExtras: ask('the most drama at GCSE and a white majority'), model: claimingModel });
    const all = textOf(r.body);
    expect(all).not.toContain('cannot be checked here');
    expect(all).not.toContain('does not give school-level ethnicity data');
    expect(r.body.summary).toContain(TRUE_CAVEAT);
    expect(r.body.sections.find(x => x.heading === 'A1. Direct Answer').body).toContain(TRUE_CAVEAT);
    expect(r.logs.find(l => l.event === 'inability_claim_removed')).toMatchObject({ tier: 'full' });
    expect(r.logs.find(l => l.event === 'inability_claim_removed').count).toBeGreaterThanOrEqual(3);
  }, SLOW);

  flagTest('platform.paywall', 'off', 'FULL (paywall off): the same wishes show their columns, the ranked list, and a line each saying where; the false claim is removed here too', async () => {
    const r = await runScenario('b3-se16-area', { bodyExtras: ask('the most drama at GCSE and a white majority'), model: claimingModel });
    expect(a2(r).body).toMatch(/GCSE drama entries \(share of all GCSE entries\) \| Pupil ethnicity \(published DfE shares\) \|/);
    expect(heading(r.body, 'A3. Your Priority')).toBeDefined();
    const w = heading(r.body, 'A3. Your Wishes');
    expect(w.body).toMatch(/\*\*GCSE drama entries\*\*: shown as a column in the table above, and ranked in "Your Priority"/);
    expect(w.body).toMatch(/\*\*Pupil ethnicity \(published DfE shares\)\*\*: shown as a column in the table above\./);
    expect(textOf(r.body)).not.toContain('cannot be checked here');
    expect(mainPayload(r).instructions).not.toContain('FREE answer: a true subset');
  }, SLOW);

  flagTest('branch.3.tailoring', 'off', 'tailoring off: no wish lines, and the guard does nothing (the model\'s text is untouched)', async () => {
    const r = await runScenario('b3-se16-area', { bodyExtras: ask('a white majority'), env: { FEATURES: 'branch.3.tailoring:off' }, model: claimingModel });
    expect(heading(r.body, 'A3. Your Wishes')).toBeUndefined();
    expect(r.logs.some(l => l.event === 'inability_claim_removed')).toBe(false);
  }, SLOW);
});
