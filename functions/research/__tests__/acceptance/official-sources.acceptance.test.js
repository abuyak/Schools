/**
 * ACCEPTANCE: "Official Sources" (feedback ticket kscq1Sy0, owner 2026-12-07: "gov uk, gias, dfe are not specified neither in primary,
 * nor in secondary sources"). The server lists the government data behind the tables, from the schools it found: no model involved.
 */
import { runScenario } from '../support/run-scenario.js';

const SLOW = 120_000;
// The server's list, the model's cited list and its web pages are ONE "Sources" section (mergeSourceSections); the official list is its first area.
const find = (body, heading) => (body.sections ?? []).find(s => s.heading === heading || (heading === 'Official Sources' && /^(?:C\d+\.\s*)?Sources$/.test(s.heading) && /Government data used in the tables/.test(s.body)));
const order = (body) => (body.sections ?? []).map(s => s.heading);

describe('Official Sources on a school answer', () => {
  test('Branch 1: the section is there, before the model\'s sources, with the school record and exam results linked by the school\'s own URN', async () => {
    const r = await runScenario('b1-redriff-primary');
    const urn = r.manifests[0]?.urn;
    expect(urn).toBeTruthy();
    const sec = find(r.body, 'Official Sources');
    expect(sec).toBeDefined();
    expect(sec.flag).toBe('none');
    expect(sec.title).toBe('Sources');
    expect(sec.body).toContain(`https://www.get-information-schools.service.gov.uk/Establishments/Establishment/Details/${urn}`);
    expect(sec.body).toContain('not written by the AI');
    const o = order(r.body);
    expect(o.filter(h => /Sources$/.test(h))).toHaveLength(1);                      // ONE sources section...
    expect(sec.body.indexOf('**Official data**')).toBeGreaterThanOrEqual(0);        // ...whose first area is the official data
    if (sec.body.includes('**Cited in this report**')) expect(sec.body.indexOf('**Official data**')).toBeLessThan(sec.body.indexOf('**Cited in this report**'));
  }, SLOW);

  test('Branch 1, an independent school: ISI, not Ofsted', async () => {
    const r = await runScenario('b1-caterham-independent');
    const sec = find(r.body, 'Official Sources');
    expect(sec).toBeDefined();
    expect(sec.body).toContain('Independent Schools Inspectorate');
    expect(sec.body).not.toContain('Ofsted inspection reports');
  }, SLOW);

  test('Branch 2: one line per school, each named', async () => {
    const r = await runScenario('b2-caterham-vs-ucs');
    const sec = find(r.body, 'Official Sources');
    expect(sec).toBeDefined();
    const lines = sec.body.split('\n').filter(l => l.startsWith('- **'));
    expect(lines).toHaveLength(2);
    expect(sec.body).toMatch(/Caterham/);
    expect(sec.body).toMatch(/University College School/);
  }, SLOW);

  test('Branch 3 (an area report) has its own sources section and gets no Official Sources section from this code', async () => {
    const r = await runScenario('b3-se16-area');
    expect(order(r.body)).not.toContain('Official Sources');
    expect(order(r.body).filter(h => /Sources$/.test(h))).toHaveLength(1);
  }, SLOW);

  test('every link in the section is a government or inspectorate address: nothing the model found can get into it', async () => {
    for (const name of ['b1-redriff-primary', 'b1-caterham-independent', 'b2-caterham-vs-ucs']) {
      const r = await runScenario(name);
      const urls = [...find(r.body, 'Official Sources').body.matchAll(/\]\((https?:\/\/[^)]+)\)/g)].map(m => new URL(m[1]).hostname);
      expect(urls.length).toBeGreaterThan(1);
      for (const host of urls) expect(host).toMatch(/(^|\.)(gov\.uk|isi\.net|nomisweb\.co\.uk)$/);
    }
  }, SLOW);
});
