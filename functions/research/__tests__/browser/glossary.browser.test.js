/**
 * BROWSER: the "What is this?" taps (web/glossary.js + app.js) in the real page.
 * Plain-English explanations next to jargon on the scorecard and in the key-figure tables, opened on a tap.
 */
import { runScenario } from '../support/run-scenario.js';
import { startStaticServer, launch, openSite, ask } from '../support/site.js';

const SLOW = 120_000;
let server, browser, base;

beforeAll(async () => {
  base = (await runScenario('b1-redriff-primary')).body;
  server = await startStaticServer();
  browser = await launch();
}, SLOW);

afterAll(async () => { await browser?.close(); await server?.close(); });

const PHONE = { width: 390, height: 844 };

/** Asks Branch 1 and returns the open site, answering with `body`. */
async function answered(body, viewport = PHONE) {
  const site = await openSite({ browser, port: server.port, viewport, respond: () => ({ status: 200, body }) });
  await ask(site.page, { branch: 'prompt_branch_1', fields: { 'f-a': 'Redriff Primary School' } });
  await site.page.waitForSelector('#result-card:not([hidden])');
  return site;
}

// the Reigate Grammar answer from the owner's report: A-level VA 0.04 rated "mixed", an Attainment 8 table, a scorecard row with no jargon
const reigate = () => ({
  ...base,
  scorecard: [
    { dimension: 'ISI inspection', rating: 'strong', note: 'ISI judged the school Excellent in February 2023.' },
    { dimension: 'Higher education', rating: 'strong', note: '80.0% of students progressed to higher education.' },
    { dimension: 'A-level value added', rating: 'mixed', note: 'A-level progress (VA) is 0.04, suggesting broadly expected progress.' },
  ],
  sections: [
    {
      heading: 'A3. Academic Performance', _partLabel: 'Part A — Official Record', flag: 'none',
      body: '::phase:: Secondary — Key Stage 4 (GCSE)\n\n**Attainment 8**\n| Category | All pupils | England |\n|---:|---:|---:|\n| Attainment 8 score | 48.0 | 46.1 |\n| English element | 15.9 | 9.8 |\n| Attainment 8 score (girls) | 47.9 | 46.1 |\n\n::phase:: Sixth form — Key Stage 5 (A-level)\n\n**A-level progress**\n| Category | All pupils | England |\n|---:|---:|---:|\n| Progress score (VA) | 0.04 | 0 |\n| Progress band | Average | — |',
    },
  ],
});

describe('"What is this?" taps', () => {
  test('a scorecard row with jargon has a tap, one without has none; the explanation is hidden until tapped, and tapping again hides it', async () => {
    const site = await answered(reigate());
    try {
      const rows = await site.page.$$('#scorecard .scorecard-row');
      expect(rows).toHaveLength(3);
      expect(await rows[0].$('.what-is')).not.toBeNull();          // ISI
      expect(await rows[1].$('.what-is')).toBeNull();               // "Higher education": nothing to explain
      const vaTap = await rows[2].$('.what-is');
      expect(vaTap).not.toBeNull();
      expect(await vaTap.getAttribute('aria-label')).toBe('What is value added?');
      expect(await vaTap.getAttribute('aria-expanded')).toBe('false');
      const panelId = await vaTap.getAttribute('aria-controls');
      expect(await site.page.isVisible('#' + panelId)).toBe(false);
      await vaTap.click();
      expect(await site.page.isVisible('#' + panelId)).toBe(true);
      expect(await vaTap.getAttribute('aria-expanded')).toBe('true');
      expect(await site.page.textContent('#' + panelId)).toMatch(/0 means exactly as expected/);
      await vaTap.click();
      expect(await site.page.isVisible('#' + panelId)).toBe(false);
      expect(await vaTap.getAttribute('aria-expanded')).toBe('false');
    } finally { await site.close(); }
  }, SLOW);

  test('under the scorecard, "What do these ratings mean?" explains the ratings, and says "Mixed" is not "bad"', async () => {
    const site = await answered(reigate());
    try {
      const tap = await site.page.$('#scorecard .scorecard-key .what-is');
      expect(await tap.textContent()).toMatch(/What do these ratings mean\?/);
      await tap.click();
      const text = await site.page.textContent('#scorecard .scorecard-key .what-is-text');
      for (const w of ['Strong', 'Good', 'Mixed', 'Weak']) expect(text).toContain(w);
      expect(text).toMatch(/does not mean the school is bad/);
    } finally { await site.close(); }
  }, SLOW);

  test('in the key-figure tables the row labels get a tap, once per term per table; number cells and unrelated rows get none', async () => {
    const site = await answered(reigate());
    try {
      const labels = await site.page.$$eval('#answer-sections table tbody tr', trs => trs.map(tr => ({
        label: tr.cells[0].childNodes[0].textContent.trim(),
        taps: tr.querySelectorAll('.what-is').length,
        tapInOtherCell: [...tr.cells].slice(1).some(c => c.querySelector('.what-is')),
      })));
      const get = (l) => labels.find(x => x.label === l);
      expect(get('Attainment 8 score').taps).toBe(1);
      expect(get('Attainment 8 score (girls)').taps).toBe(0);     // already offered in this table
      expect(get('English element').taps).toBe(0);
      expect(get('Progress score (VA)').taps).toBe(1);
      expect(get('Progress band').taps).toBe(0);
      expect(labels.some(l => l.tapInOtherCell)).toBe(false);
    } finally { await site.close(); }
  }, SLOW);

  test('an answer with nothing to explain has no taps in its tables (the Redriff primary answer)', async () => {
    const site = await answered(base);
    try {
      const inTables = await site.page.$$eval('#answer-sections table .what-is', els => els.map(e => e.getAttribute('aria-label')));
      for (const label of inTables) expect(label).toMatch(/^What is /);
      expect(await site.page.$$eval('#scorecard .scorecard-key .what-is', els => els.length)).toBe(1);   // the key is always offered under a scorecard
    } finally { await site.close(); }
  }, SLOW);
});
