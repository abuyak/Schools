/**
 * ACCEPTANCE (feedback tickets 2027-01-02):
 *  - "There are 3 sources sections ... We need to have 1": every path's full answer has ONE section called Sources;
 *  - "Best next moves always suggests the same thing": the instructions for those moves ask for specific, finding-based moves and give the right deadlines.
 */
import { runScenario } from '../support/run-scenario.js';

const SLOW = 120_000;
const sourcesSections = (r) => (r.body.sections ?? []).filter(s => /^(?:C\d+\.\s*)?(?:Official |Primary |Secondary )?Sources?$/i.test(s.heading));
const hasWebSearch = (p) => Array.isArray(p.tools) && p.tools.some(t => t.type === 'web_search');

describe('one Sources section', () => {
  test.each(['b1-redriff-primary', 'b2-redriff-vs-reigate', 'b3-se16-area'])('%s: exactly one, with the official data in it', async (name) => {
    const r = await runScenario(name);
    const found = sourcesSections(r);
    expect(found.map(s => s.heading)).toHaveLength(1);
    expect(found[0].title).toBe('Sources');
    expect(found[0].body).toMatch(/gov\.uk|service\.gov/);
  }, SLOW);

  test('Branch 1: the official data, the cited list and the web pages are areas of that one section', async () => {
    const r = await runScenario('b1-redriff-primary');
    const body = sourcesSections(r)[0].body;
    expect(body).toMatch(/\*\*Official data\*\*/);
    expect(body).toMatch(/\*\*Cited in this report\*\*/);
  }, SLOW);
});

describe('best next moves', () => {
  test('Branch 1 and Branch 2: the research call asks for specific, finding-based moves, with the deadlines and no forum-based recommendations', async () => {
    for (const name of ['b1-redriff-primary', 'b2-redriff-vs-reigate']) {
      const research = (await runScenario(name)).modelPayloads.find(hasWebSearch).instructions;
      expect(research).toMatch(/a generic move \("visit an open evening"/i);
      expect(research).toMatch(/tied to a finding in THIS/);
      expect(research).toMatch(/15 January/);
      expect(research).toMatch(/31 October/);
      expect(research).toMatch(/Never recommend a school because of a forum post/);
      expect(research).not.toMatch(/Visit: open day date or how to book/);         // the old template that produced the same three moves every time
    }
  }, SLOW);
});
