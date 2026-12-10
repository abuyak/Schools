/** ACCEPTANCE: through the real handler, each branch's response marks exactly the model-written research and verdict sections as paid; tables built by code, the header and source lists are not. */
import { runScenario } from '../support/run-scenario.js';
import { isPaidSection } from '../../section-titles.js';

const SLOW = 120_000;
const paid = (r) => (r.body.sections ?? []).filter(s => s.paid === true).map(s => s.heading);
const free = (r) => (r.body.sections ?? []).filter(s => s.paid !== true).map(s => s.heading);

describe('paid sections in real responses', () => {
  test.each(['b1-redriff-primary', 'b2-redriff-vs-reigate', 'b3-se16-area'])('%s: `paid` is on exactly the sections isPaidSection names, and is never false', async (name) => {
    const r = await runScenario(name);
    expect(r.body.status).toBe('completed');
    for (const s of r.body.sections) expect([s.heading, s.paid === undefined || s.paid === true]).toEqual([s.heading, true]);
    for (const s of r.body.sections) expect([s.heading, s.paid === true]).toEqual([s.heading, isPaidSection(s.heading)]);
    expect(paid(r).length).toBeGreaterThan(0);
  }, SLOW);

  test('Branch 1: the research and verdict sections are paid; the official record tables and sources are free', async () => {
    const r = await runScenario('b1-redriff-primary');
    expect(paid(r)).toEqual(expect.arrayContaining(['B1. Pupil Experience', 'B2. Admissions', 'C1. School Character']));
    expect(free(r)).toEqual(expect.arrayContaining(['A2. Inspection Outcomes', 'A3. Academic Performance']));
    expect(free(r).some(h => /sources/i.test(h))).toBe(true);
  }, SLOW);

  test('Branch 3: the nearby-schools table, the shortlist and the area data (all built by code) are free', async () => {
    const r = await runScenario('b3-se16-area');
    for (const h of ['A2. Nearby Schools', 'A3. Where to look first', 'B1. Area Profile', 'B2. Crime & Safety']) expect(free(r)).toContain(h);
    expect(paid(r)).toEqual(expect.arrayContaining(['A4. Area Strengths & Weaknesses', 'C2. Tradeoffs & Risks', 'C3. Best Next Moves']));
  }, SLOW);
});
