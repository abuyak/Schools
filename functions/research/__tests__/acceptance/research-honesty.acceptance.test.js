/**
 * ACCEPTANCE: the full report no longer sells nothing (critical review of two real reports, 2026-12-12):
 *  - a research section that found nothing is left out (the model writes NO_FINDINGS, the server drops it);
 *  - a search-results page is never shown as a source;
 *  - the model is told today's date and not to present past dates as upcoming, and to link only pages that state the claim.
 */
import { runScenario } from '../support/run-scenario.js';
import { AI_SECTIONS } from '../support/fake-model.js';

const SLOW = 120_000;
const hasWebSearch = (p) => Array.isArray(p.tools) && p.tools.some(t => t.type === 'web_search');
const analysis = (bodyFor) => ({ title: 'T', summary: 'S', scorecard: [{ dimension: 'Inspection', rating: 'strong', note: 'n' }],
  sections: AI_SECTIONS.prompt_branch_1.map(heading => ({ heading, body: bodyFor(heading), flag: 'none' })) });

describe('Branch 1 full report', () => {
  test('sections that found nothing are left out, and a search page is not a source', async () => {
    const r = await runScenario('b1-redriff-primary', { model: { analysis: analysis((h) =>
      /^B4\./.test(h) ? 'NO_FINDINGS' : /^B5\./.test(h) ? '`NO_FINDINGS`'
      : /^B2\./.test(h) ? '- Apply through the council. [Admissions](https://school.example/admissions) [Search results](https://www.google.com/search?q=redriff+mumsnet)'
      : `- Scripted text for ${h}.`) } });
    const headings = r.body.sections.map(s => s.heading);
    expect(headings).not.toContain('B4. Community Sentiment');
    expect(headings).not.toContain('B5. Destinations');
    expect(headings).toEqual(expect.arrayContaining(['B2. Admissions', 'C2. Pros and Cons']));
    const b2 = r.body.sections.find(s => s.heading === 'B2. Admissions').body;
    expect(b2).toContain('https://school.example/admissions');
    expect(b2).not.toMatch(/google\.com\/search/);
  }, SLOW);

  test('the research call is told today\'s date, to never present a past date as upcoming, and to link only pages that state the claim', async () => {
    const r = await runScenario('b1-redriff-primary');
    const research = r.modelPayloads.find(hasWebSearch).instructions;
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
    expect(research).toContain(`Today is ${today} (UK)`);
    expect(research).toMatch(/never present it as upcoming/i);
    expect(research).toMatch(/Never link a search-results page/);
    expect(research).toMatch(/NO_FINDINGS/);                           // the prompt tells the model what to write when it finds nothing
    expect(research).toMatch(/A search page is not a source/);
  }, SLOW);
});
