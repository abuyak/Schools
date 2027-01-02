/**
 * BROWSER (feedback ticket 2027-01-02: "KS2, 4 and 5 need separate observation sections for each rather than 1 Academic performance observations in the
 * end"): each Key Stage's observations are drawn right after that stage's own area, not together at the end.
 */
import { runScenario } from '../support/run-scenario.js';
import { startStaticServer, launch, openSite, ask } from '../support/site.js';

const SLOW = 120_000;
let server, browser, base;
beforeAll(async () => { base = (await runScenario('b1-redriff-primary')).body; server = await startStaticServer(); browser = await launch(); }, SLOW);
afterAll(async () => { await browser?.close(); await server?.close(); });

const body = () => ({
  ...base,
  sections: [
    { heading: 'A3. Academic Performance', _partLabel: 'Part A — Official Record', flag: 'none',
      body: '::phase:: Primary — Key Stage 2\n\n**Reading**\n| Category | School |\n|---|---:|\n| Reading | 80% |\n\n::phase:: Secondary — Key Stage 4 (GCSE)\n\n**Attainment 8**\n| Category | School |\n|---|---:|\n| Attainment 8 | 48.0 |\n\n::phase:: Sixth form — Key Stage 5 (A-level)\n\n**A-level**\n| Category | School |\n|---|---:|\n| Grade | B |' },
    { heading: 'A3. KS5 Observations', title: 'Academic Performance (KS5) - Observations', body: '- KS5 observation text', flag: 'none' },
    { heading: 'A3. KS2 Observations', title: 'Academic Performance (KS2) - Observations', body: '- KS2 observation text', flag: 'none' },
    { heading: 'A3. KS4 Observations', title: 'Academic Performance (KS4) - Observations', body: '- KS4 observation text', flag: 'none' },
  ],
});

test('each stage\'s observations follow that stage, whatever order the server sent them in', async () => {
  const site = await openSite({ browser, port: server.port, viewport: { width: 390, height: 844 }, respond: () => ({ status: 200, body: body() }) });
  try {
    await ask(site.page, { branch: 'prompt_branch_1', fields: { 'f-a': 'Redriff Primary School' } });
    await site.page.waitForSelector('#result-card:not([hidden])');
    const text = await site.page.textContent('#answer-sections');
    const at = (s) => text.indexOf(s);
    for (const s of ['Reading', 'KS2 observation text', 'Attainment 8', 'KS4 observation text', 'A-level', 'KS5 observation text']) expect([s, at(s) >= 0]).toEqual([s, true]);
    expect(at('KS2 observation text')).toBeGreaterThan(at('Reading'));
    expect(at('KS2 observation text')).toBeLessThan(at('Attainment 8'));
    expect(at('KS4 observation text')).toBeGreaterThan(at('Attainment 8'));
    expect(at('KS4 observation text')).toBeLessThan(at('Grade'));
    expect(at('KS5 observation text')).toBeGreaterThan(at('Grade'));
    expect(site.pageErrors).toEqual([]);
  } finally { await site.close(); }
}, SLOW);

test('an "Oxbridge admissions" area after the sixth-form stage is drawn as its own area with its table, and the KS5 observations stay next to the KS5 stage', async () => {
  const b = body();
  b.sections[0].body += '\n\n::phase:: Sixth form — Oxbridge admissions\n\n| | Oxford | Cambridge |\n|---|---:|---:|\n| Offers | 174–176 | 67 |\n\n_Totals across the years shown, not one year._';
  const site = await openSite({ browser, port: server.port, viewport: { width: 390, height: 844 }, respond: () => ({ status: 200, body: b }) });
  try {
    await ask(site.page, { branch: 'prompt_branch_1', fields: { 'f-a': 'Redriff Primary School' } });
    await site.page.waitForSelector('#result-card:not([hidden])');
    const text = await site.page.textContent('#answer-sections');
    expect(text).toContain('Oxbridge admissions');
    expect(text).toContain('174–176');
    expect(text).toContain('Totals across the years shown');
    expect(text).not.toContain('::phase::');
    expect(text.indexOf('KS5 observation text')).toBeGreaterThan(text.indexOf('Grade'));
    expect(site.pageErrors).toEqual([]);
  } finally { await site.close(); }
}, SLOW);
