/**
 * BROWSER — the real front end (web/index.html + app.js + styles.css) in a real browser (Chromium), seam 8 in
 * docs/architecture.html: "response to browser".
 *
 * The page is real. The Lambda is replaced by the test, and what it answers is, wherever possible, the REAL output of
 * the whole backend pipeline (the acceptance harness: real handler + real govuk.js on recorded government pages +
 * scripted model). So this also proves the contract between the two halves: the JSON the backend really produces is
 * something the page really draws.
 *
 * Run:  npm run test:browser          (needs Chromium: `npx playwright install chromium`, or CHROMIUM_PATH=/path/to/chrome)
 * Not part of `npm test` (which stays browser-free and offline); CI runs it as its own job, and deploy waits for it.
 */
import { runScenario } from '../support/run-scenario.js';
import { renderPartBArea } from '../../govuk.js';
import { startStaticServer, launch, openSite, ask } from '../support/site.js';

const SLOW = 120_000;
// what is typed into each branch's fields, and the one question text the page then sends
const F = { b3: { 'f-area': 'SE16 5LQ' }, b1: { 'f-a': 'Redriff Primary School' }, b2: { 'f-a': 'Caterham School', 'f-b': 'University College School' } };
const Q = { b1: 'Tell me about Redriff Primary School.', b2: 'Compare Caterham School and University College School.' };

let server, browser;
const real = {};   // name -> the backend's real JSON response

beforeAll(async () => {
  // Sequential on purpose: each scenario swaps the global fetch while it runs.
  for (const name of ['b1-redriff-primary', 'b1-caterham-independent', 'b2-caterham-vs-ucs', 'b3-se16-area']) real[name] = (await runScenario(name)).body;
  const C1 = '| Dimension | Rating | Note |\n|---|---:|---|\n| State primary depth | Good | x |\n| Fallback strength | Good | model only |\n| Commute practicality | Mixed | y |';
  real['b3-c1'] = (await runScenario('b3-se16-area', { model: { analysis: { title: 'T', summary: 'Verdict paragraph.', scorecard: [], sections: [{ heading: 'C1. Area Assessment', body: C1, flag: 'none' }] } } })).body;
  // Land Registry is blocked from the recording machine, so B3 is the REAL renderer fed synthetic sales, swapped into the real response
  const b3 = renderPartBArea({ postcode: 'SE16 5LQ', pricePaid: { radiusM: 800, yearsBack: 5, totalTransactions: 119, medianAllTypes: '£450,000', byType: { 'Flat / Maisonette': '£450,000', Terraced: '£740,000' }, byTypeCounts: { 'Flat / Maisonette': 98, Terraced: 8 }, truncatedPostcodes: 0 } }).find(x => /^B3\./.test(x.heading));
  real['b3-housing'] = { ...real['b3-se16-area'], sections: real['b3-se16-area'].sections.map(x => (/^B3\./.test(x.heading) ? { ...x, body: b3.body } : x)) };
  real['b1-partial'] = (await runScenario('b1-redriff-primary', { model: { analysis: 500 } })).body;
  real['b1-rate-limited'] = (await runScenario('b1-redriff-primary', { model: { quickTake: 429 } })).body;
  server = await startStaticServer();
  browser = await launch();
}, SLOW);

afterAll(async () => { await browser?.close(); await server?.close(); });

/** Opens the site, asks, and waits for the answer card. */
async function answered({ branch, name, status = 200, viewport, features, body }) {
  const site = await openSite({ browser, port: server.port, viewport, features, respond: () => ({ status, body: body ?? real[name] }) });
  await ask(site.page, { branch, fields: { prompt_branch_1: F.b1, prompt_branch_2: F.b2, prompt_branch_3: F.b3 }[branch] });
  await site.page.waitForSelector('#result-card:not([hidden])');
  return site;
}

const headings = (page) => page.$$eval('#answer-sections .answer-section h4', hs => hs.map(h => h.textContent));
/** The order the page draws the headings in: grouped (official record, then Academic performance, then research or area data, then the verdict).
 *  Academic performance draws a Key Stage area (its own heading) before the A3 sections of that stage; Branch 1's single "A3. Academic Performance"
 *  section is drawn as its stages, with no heading of its own. */
function drawnOrder(sections) {
  const area = sections.some(x => /Part B\s*[\u2014-]\s*Area Data/i.test(x._partLabel || ''));
  let part = 'A';
  const tagged = sections.flatMap(x => {
    const m = /^Part\s+([ABC])/i.exec(x._partLabel || ''); if (m) part = m[1].toUpperCase();
    const g = part === 'A' ? (area ? 0 : (/^A3\b/.test(x.heading) ? 1 : 0)) : part === 'B' ? 2 : 3;
    if (g === 1 && /^A3\.\s*Academic Performance\s*$/i.test(x.heading)) return [...x.body.matchAll(/^::phase::\s*(.+)$/gm)].map(mm => ({ g, h: mm[1] }));
    return [...(g === 1 && x._phaseLabel && /^A3\.\d+/.test(x.heading) ? [{ g, h: x._phaseLabel }] : []), { g, h: x.title ?? x.heading }];
  });
  return [0, 1, 2, 3].flatMap(g => tagged.filter(t => t.g === g).map(t => t.h));
}
const groupTitles = (page) => page.$$eval('#answer-sections .group-title', ts => ts.map(t => t.textContent));
/** On a phone the groups start closed: this opens them all (the toolbar button), and waits for the tables to be measured. */
const openAll = async (page) => { await page.click('#toggle-all-btn'); await page.waitForTimeout(400); };
/** Number of markdown tables in the backend's sections (a table = a run of lines starting with "|"). */
const tablesIn = (sections) => sections.reduce((n, s) => n + (s.body ?? '').split('\n').filter((l, i, a) => /^\s*\|/.test(l) && !(i && /^\s*\|/.test(a[i - 1]))).length, 0);

describe('Branch 1 — the backend\'s real response, drawn', () => {
  let site;
  beforeAll(async () => { site = await answered({ branch: 'prompt_branch_1', name: 'b1-redriff-primary' }); }, SLOW);
  afterAll(() => site?.close());

  test('sends the chosen branch and the question typed', () => {
    expect(site.requests).toEqual([{ branch: 'prompt_branch_1', question: Q.b1, schools: ['Redriff Primary School'] }]);       // the name as typed rides along with the sentence
  });

  test('shows the header: title, summary, and the traffic-light scorecard with its rating colours', async () => {
    expect(await site.page.textContent('#result-title')).toBe('Scripted title');
    expect(await site.page.textContent('#result-summary')).toBe('Scripted summary.');
    const rows = await site.page.$$eval('#scorecard .scorecard-row', rs => rs.map(r => ({
      dim: r.querySelector('.scorecard-dimension').textContent,
      badge: r.querySelector('.scorecard-badge').className,
      text: r.querySelector('.scorecard-badge').textContent,
    })));
    expect(rows).toHaveLength(real['b1-redriff-primary'].scorecard.length);
    expect(rows[0]).toMatchObject({ dim: 'Inspection', text: 'Strong' });
    expect(rows[0].badge).toContain('rating-strong');
    expect(await site.page.isVisible('#scorecard')).toBe(true);
  });

  test('draws every section the backend sent, grouped (official record, school results, research, verdict) with the backend order kept inside each group', async () => {
    expect(await headings(site.page)).toEqual(drawnOrder(real['b1-redriff-primary'].sections));
  });

  test('groups the sections into four accordions in the design\'s order, each opening on the right first section', async () => {
    expect(await groupTitles(site.page)).toEqual(['Official record', 'Academic performance', 'School life and admissions', 'Verdict and sources']);
    const firsts = await site.page.$$eval('#answer-sections .answer-group', gs => gs.map(g => ({ id: g.id, first: g.querySelector('.answer-section h4').textContent.slice(0, 2), n: g.querySelectorAll(':scope > .answer-group-body > .answer-section').length, count: g.querySelector('.group-count').textContent })));
    expect(firsts.map(g => g.first)).toEqual(['Sc', 'Pr', 'Pu', 'Sc']);             // School Identity; Academic performance opens on its first Key Stage area (Primary); Pupil Experience; School Character
    expect(firsts.map(g => g.id)).toEqual(['grp-official-record', 'grp-academic-performance', 'grp-school-life-and-admissions', 'grp-verdict-and-sources']);
    for (const g of firsts) expect(g.count).toBe(g.n === 1 ? '1 section' : `${g.n} sections`);
    const a3 = real['b1-redriff-primary'].sections.find(x => /^A3\.\s*Academic Performance\s*$/i.test(x.heading));
    const stages = (a3.body.match(/^::phase::/gm) || []).length;
    expect(firsts.reduce((n, g) => n + g.n, 0)).toBe(real['b1-redriff-primary'].sections.length - 1 + stages);       // none dropped, none invented: the A3 section is drawn as its Key Stage areas
    expect(await site.page.$$eval('#answer-sections .part-divider', d => d.length)).toBe(0);              // the group titles replace the Part labels
  });

  test('a contents list above the answer links to each group; a link opens its group and moves focus to its heading', async () => {
    const links = await site.page.$$eval('#answer-contents a', as => as.map(a => [a.textContent, a.getAttribute('href')]));
    expect(links.map(l => l[0])).toEqual(['Official record', 'Academic performance', 'School life and admissions', 'Verdict and sources']);
    await site.page.click('#toggle-all-btn');                                                              // close every group first
    expect(await site.page.$$eval('.answer-group.collapsed', g => g.length)).toBe(4);
    await site.page.click('#answer-contents a >> nth=3');
    expect(await site.page.$eval('#grp-verdict-and-sources .group-toggle', b => b.getAttribute('aria-expanded'))).toBe('true');
    expect(await site.page.$$eval('.answer-group.collapsed', g => g.length)).toBe(3);                     // only that group opened
    expect(await site.page.evaluate(() => document.activeElement.className)).toBe('group-toggle');
    await site.page.click('#toggle-all-btn');                                                              // back to all open for the next tests
  });

  test('turns every markdown table into a real <table> and leaves no raw pipes or separators on screen', async () => {
    const want = tablesIn(real['b1-redriff-primary'].sections);
    expect(want).toBeGreaterThanOrEqual(5);
    expect(await site.page.$$eval('#answer-sections table.md-table', t => t.length)).toBe(want);   // none dropped, none invented
    const text = await site.page.innerText('#answer-sections');
    expect(text).not.toMatch(/\|\s*-{3,}/);                       // "| --- |" separator rows
    expect(await site.page.$$eval('#answer-sections table.md-table', ts => ts.every(t => t.querySelectorAll('thead th').length > 0 && t.querySelectorAll('tbody tr').length > 0))).toBe(true);
  });

  test('shows no leaked JavaScript values (undefined, NaN, [object …]) anywhere in the answer', async () => {
    const text = await site.page.innerText('#result-card');
    expect(text).not.toMatch(/\bundefined\b|\bNaN\b|\[object |\bnull\b/);
  });

  test('says "Answer ready." and leaves the submit button usable', async () => {
    expect(await site.page.textContent('#form-status')).toBe('Answer ready.');
    expect(await site.page.isDisabled('#submit-button')).toBe(false);
  });

  test('the paywall panel is not shown (it is switched off until the paywall is built)', async () => {
    expect(await site.page.isVisible('#premium-panel')).toBe(false);
  });

  test('reports the funnel to analytics: branch_selected → question_submitted → result_rendered', async () => {
    const names = site.analytics.map(e => e.event);
    expect(names).toEqual(expect.arrayContaining(['branch_selected', 'question_submitted', 'result_rendered']));
    expect(names.indexOf('question_submitted')).toBeLessThan(names.indexOf('result_rendered'));
    const rendered = site.analytics.find(e => e.event === 'result_rendered');
    expect(rendered).toMatchObject({ branch: 'prompt_branch_1' });
    expect(typeof rendered.ms).toBe('number');
  });

  test('no uncaught JavaScript errors', () => { expect(site.pageErrors).toEqual([]); });
});

describe('Branch 1 — Academic performance: a collapsible area per Key Stage', () => {
  let site;
  beforeAll(async () => { site = await answered({ branch: 'prompt_branch_1', name: 'b1-caterham-independent' }); }, SLOW);
  afterAll(() => site?.close());

  test('draws the Secondary and Sixth form areas, no raw marker, and no second "Academic performance" heading inside the group', async () => {
    const labels = await site.page.$$eval('#grp-academic-performance .answer-section--stage > .answer-section-heading-row h4', hs => hs.map(h => h.textContent));
    // the third area is the school's Oxford and Cambridge admissions (branch.1.oxbridge, on by default since 2027-01-02)
    expect(labels).toEqual(['Secondary — Key Stage 4 (GCSE)', 'Sixth form — Key Stage 5 (A-level)', 'Sixth form — Oxbridge admissions']);
    const text = await site.page.$eval('#answer-sections', e => e.textContent);
    expect(text).not.toContain('::phase::');
    expect(text).not.toMatch(/Key Stage 4 \(2024\/25\)/);
    expect(await headings(site.page)).not.toContain('A3. Academic Performance');           // the group says it; a section repeating it was the doubling
    expect(await site.page.$$eval('#grp-academic-performance .answer-section--stage table', ts => ts.length)).toBeGreaterThan(3);   // the tables are inside the areas
  });

  test('each area opens and closes on its own, and the observations stay outside the areas', async () => {
    const stage = (i) => site.page.locator('#grp-academic-performance .answer-section--stage').nth(i);
    const toggle = (i) => stage(i).locator(':scope > .answer-section-heading-row .section-toggle');
    const body = (i) => stage(i).locator(':scope > .answer-section-body');
    await site.page.click('#toggle-all-btn');                                       // open the groups (they start closed on a phone only; this just makes sure)
    if (await site.page.$eval('#grp-academic-performance', g => g.classList.contains('collapsed'))) await site.page.click('#grp-academic-performance .group-toggle');
    expect(await toggle(0).getAttribute('aria-expanded')).toBe('true');
    await toggle(0).click();
    expect(await toggle(0).getAttribute('aria-expanded')).toBe('false');
    expect(await body(0).isVisible()).toBe(false);
    expect(await body(1).isVisible()).toBe(true);                                   // the other area is untouched
    await toggle(0).click();
    expect(await body(0).isVisible()).toBe(true);
    const outside = await site.page.$$eval('#grp-academic-performance .answer-group-body > .answer-section:not(.answer-section--stage) h4', hs => hs.map(h => h.textContent));
    expect(outside).toEqual(['Academic Performance - Observations']);
  });
});

describe('Branch 2 — comparison: the same Key Stage areas as Branch 1', () => {
  let site;
  beforeAll(async () => { site = await answered({ branch: 'prompt_branch_2', name: 'b2-caterham-vs-ucs' }); }, SLOW);
  afterAll(() => site?.close());

  test('draws "Secondary — Key Stage 4" then "Sixth form — Key Stage 5" as areas, each holding its A3 sections', async () => {
    const areas = await site.page.$$eval('#grp-academic-performance .answer-section--stage', as => as.map(a => ({
      label: a.querySelector(':scope > .answer-section-heading-row h4').textContent,
      inside: [...a.querySelectorAll(':scope > .answer-section-body > .answer-section h4')].map(h => h.textContent),
    })));
    expect(areas.map(a => a.label)).toEqual(['Secondary — Key Stage 4 (GCSE)', 'Sixth form — Key Stage 5 (A-level)']);
    expect(areas[0].inside.length).toBeGreaterThanOrEqual(4);
    expect(areas[1].inside.length).toBeGreaterThanOrEqual(3);
    for (const a of areas) for (const h of a.inside) expect(h).not.toMatch(/^[ABC]?\d/);                  // plain titles: no A3.1. in front
    expect(areas[0].inside.some(h => /Attainment 8/.test(h))).toBe(true);                         // KS4 tables under KS4
    expect(areas[1].inside.some(h => /A-level Attainment/.test(h))).toBe(true);                   // KS5 tables under KS5
  });

  test('the areas are siblings in order, with the "not published" marker and the observations after them, not inside', async () => {
    const order = await site.page.$$eval('#grp-academic-performance .answer-group-body > *', els => els.map(e => (e.classList.contains('answer-section--stage') ? 'STAGE' : e.querySelector('h4').textContent)));
    expect(order).toEqual(['STAGE', 'STAGE', 'Not published for these schools', 'Academic Performance - Observations']);
  });

  test('Branch 1 and Branch 2 draw Academic performance the same way: group, Key Stage areas, then observations', async () => {
    const shape = (page) => page.$$eval('#grp-academic-performance .answer-group-body > .answer-section', as => as.map(a => (a.classList.contains('answer-section--stage') ? 'stage' : 'section')));
    const b2 = await shape(site.page);
    const other = await answered({ branch: 'prompt_branch_1', name: 'b1-caterham-independent' });
    try {
      const b1 = await shape(other.page);
      expect(b1.filter(x => x === 'stage').length).toBe(b2.filter(x => x === 'stage').length + 1);   // both: Secondary and Sixth form; Branch 1 also has the Oxbridge admissions area (branch.1.oxbridge)
      expect(b1.slice(0, 2)).toEqual(b2.slice(0, 2));
      expect(b1[b1.length - 1]).toBe('section'); expect(b2[b2.length - 1]).toBe('section');       // observations last in both
    } finally { await other.close(); }
  });

  test('a section with no data is a compact marker: its heading and one italic line, no thumbs, in numbered order', async () => {
    const markers = real['b2-caterham-vs-ucs'].sections.filter(s => s._empty).map(s => s.title);
    expect(markers).toEqual(['Not published for these schools']);                // ONE line, not a heading and a line for each table
    const drawn = await site.page.$$eval('#answer-sections .answer-section--empty', els => els.map(a => ({
      heading: a.querySelector('h4').textContent,
      thumbs: a.querySelectorAll('.section-feedback-mini').length,
      tables: a.querySelectorAll('table').length,
      text: a.querySelector('.answer-section-body').textContent,
      height: Math.round(a.getBoundingClientRect().height),
    })));
    expect(drawn.map(d => d.heading)).toEqual(markers);
    for (const d of drawn) {
      expect(d.thumbs).toBe(0);
      expect(d.tables).toBe(0);
      expect(d.text).toMatch(/^(No data available|Not published|No figures for these schools)/);                // italic, with no stray underscores
      expect(d.height).toBeLessThan(110);                          // a line or two, not a card
    }
    const normal = await site.page.$eval('.answer-section:not(.answer-section--empty) .section-feedback-mini', () => true);
    expect(normal).toBe(true);                                      // real sections keep their thumbs
  });

  test('every section still draws (KS5 included), in four groups', async () => {
    expect(await headings(site.page)).toEqual(drawnOrder(real['b2-caterham-vs-ucs'].sections));
    expect(await groupTitles(site.page)).toEqual(['Official record', 'Academic performance', 'School life and admissions', 'Verdict and sources']);
  });
});

describe('Branch 3 — area report', () => {
  test('draws every section the backend sent', async () => {
    const site = await answered({ branch: 'prompt_branch_3', name: 'b3-se16-area' });
    try {
      expect(await headings(site.page)).toEqual(drawnOrder(real['b3-se16-area'].sections));
      expect(site.pageErrors).toEqual([]);
    } finally { await site.close(); }
  }, SLOW);
});

describe('Branch 3 — the area school table: band words become colour chips', () => {
  let site;
  beforeAll(async () => { site = await answered({ branch: 'prompt_branch_3', name: 'b3-se16-area' }); }, SLOW);
  afterAll(() => site?.close());

  test('the table is a real <table> with the six columns, one row per school, scrollable on its own', async () => {
    const t = await site.page.$$eval('#answer-sections table.md-table', ts => ts.map(x => [...x.querySelectorAll('thead th')].map(h => h.textContent)).find(h => h[0] === 'School'));
    expect(t).toEqual(['School', 'Phase · ages', 'Walk', 'Inspection', 'Results', 'Overall']);
    const rows = await site.page.$$eval('#answer-sections table.md-table tbody tr', rs => rs.filter(r => r.cells.length === 6 && r.cells[1].textContent.includes('·')).length);
    expect(rows).toBeGreaterThanOrEqual(25);
  });

  test('Inspection, Results and Overall cells get a coloured chip for their band word; Ofsted\'s own words take their band\'s colour', async () => {
    const chips = await site.page.$$eval('#answer-sections .band-chip', cs => cs.map(c => ({ text: c.textContent, cls: c.className })));
    expect(chips.length).toBeGreaterThan(40);
    const byText = (t) => chips.filter(c => c.text === t).map(c => c.cls);
    for (const [text, band] of [['Strong', 'strong'], ['Outstanding', 'strong'], ['Good', 'good'], ['Mixed', 'mixed']]) {
      const found = byText(text);
      if (found.length) for (const cls of found) expect(cls).toContain(`rating-${band}`);
    }
    expect(byText('Strong').length).toBeGreaterThan(0);
    expect(byText('Outstanding').length).toBeGreaterThan(0);
  });

  test('a grade marked "out of date" is plain text with no colour chip; so are "ungraded visit" and "not scored"', async () => {
    const stale = await site.page.$$eval('#answer-sections tbody td', tds => tds.filter(td => /out of date/.test(td.textContent)).map(td => td.querySelectorAll('.band-chip').length));
    expect(stale.length).toBeGreaterThan(0);
    expect(stale.every(n => n === 0)).toBe(true);
    const plain = await site.page.$$eval('#answer-sections tbody td', tds => tds.filter(td => /^(ungraded visit|not scored)/.test(td.textContent.trim())).map(td => td.querySelectorAll('.band-chip').length));
    expect(plain.every(n => n === 0)).toBe(true);
  });

  test('the chip is only for the three band columns: school names, phases and walks never get one', async () => {
    const bad = await site.page.$$eval('#answer-sections tbody tr', rs => rs.filter(r => r.cells.length === 6 && [0, 1, 2].some(i => r.cells[i].querySelector('.band-chip'))).length);
    expect(bad).toBe(0);
  });

  test('other tables are untouched: Branch 1\'s inspection table ("Overall grade | Good") gets no chips', async () => {
    const b1 = await answered({ branch: 'prompt_branch_1', name: 'b1-redriff-primary' });
    try { expect(await b1.page.$$eval('#answer-sections .band-chip', c => c.length)).toBe(0); } finally { await b1.close(); }
  }, SLOW);

  test('B1 Area Profile shows the census tables (age, qualifications, housing, cars) and no table has an empty-dash cell', async () => {
    const t = await site.page.$$eval('#answer-sections .answer-section', as => as.filter(a => /^B1\./.test(a.querySelector('.section-feedback-mini')?.dataset.section ?? '')).map(a => ({ heads: [...a.querySelectorAll('thead th:first-child')].map(h => h.textContent), dashes: [...a.querySelectorAll('td')].filter(td => td.textContent.trim() === '—').length })));
    expect(t).toHaveLength(1);
    expect(t[0].heads).toEqual(expect.arrayContaining(['Location', 'Deprivation', 'Age (Census 2021)', 'Highest qualification, adults 16+ (Census 2021)', 'Housing, households (Census 2021)', 'Cars and vans, households (Census 2021)']));
    expect(t[0].dashes).toBe(0);
  });

  test('B2 Crime & Safety: a category table with a total row, then a short comparison table with nearby areas, and the "counts, not rates" warning', async () => {
    const t = await site.page.$$eval('#answer-sections .answer-section', as => as.filter(a => /^B2\./.test(a.querySelector('.section-feedback-mini')?.dataset.section ?? '')).map(a => ({
      tables: [...a.querySelectorAll('table')].map(tb => ({ headers: [...tb.querySelectorAll('thead th')].map(h => h.textContent), rows: tb.querySelectorAll('tbody tr').length, last: tb.querySelector('tbody tr:last-child')?.textContent, bold: [...tb.querySelectorAll('tbody td strong')].map(x => x.textContent) })),
      text: a.textContent })));
    expect(t).toHaveLength(1);
    expect(t[0].tables).toHaveLength(2);
    const [cats, cmp] = t[0].tables;
    expect(cats.headers).toEqual(['Category', 'Crimes', 'Share']);
    expect(cats.rows).toBeGreaterThanOrEqual(8);
    expect(cats.last).toMatch(/All recorded crime/);
    expect(cmp.headers).toEqual(['Area', 'Crimes', 'Compared with here']);
    expect(cmp.rows).toBeGreaterThanOrEqual(3);
    expect(cmp.rows).toBeLessThanOrEqual(5);
    expect(cmp.bold.some(x => /^Here \(SE16 5LQ\)$/.test(x))).toBe(true);        // "here" stands out
    expect(t[0].text).toMatch(/counts, not rates/);
    expect(t[0].text).not.toContain('**');
  });

  test('A2 starts with the italic "measured from" line, and the bands text follows', async () => {
    const a2 = await site.page.$$eval('#answer-sections .answer-section', as => as.filter(a => /^A2\./.test(a.querySelector('.section-feedback-mini')?.dataset.section ?? '')).map(a => ({ first: a.querySelector('em')?.textContent, text: a.textContent })));
    expect(a2[0].first).toMatch(/^Everything on this page is measured from the centre of SE16 5LQ/);
    const i = a2[0].text.indexOf('How the bands work');
    expect(i).toBeGreaterThan(0);
    expect(a2[0].text.slice(i, i + 2000)).toMatch(/Overall: the average of the inspection band and the results band/);
  });

  test('"How the bands work" is behind a tap (owner feedback 2026-12-08: too much text): closed by default, opens on a tap, same words inside', async () => {
    const sel = '#answer-sections .bands-key';
    expect(await site.page.$$(sel)).toHaveLength(1);
    const btn = site.page.locator(sel + ' button.what-is');
    expect(await btn.textContent()).toBe('How the bands work');
    expect(await btn.getAttribute('aria-expanded')).toBe('false');
    expect(await site.page.locator(sel + ' .what-is-text').isVisible()).toBe(false);
    await btn.click();
    expect(await btn.getAttribute('aria-expanded')).toBe('true');
    const shown = await site.page.locator(sel + ' .what-is-text').innerText();
    expect(shown).toMatch(/Inspection: the latest Ofsted grade/);
    expect(shown).toMatch(/Overall: the average of the inspection band and the results band/);
    await btn.click();
    expect(await site.page.locator(sel + ' .what-is-text').isVisible()).toBe(false);
  });

  test('the walk detour marker ⚠ is visible, and the page does not scroll sideways on a phone', async () => {
    expect(await site.page.$$eval('#answer-sections tbody td', tds => tds.filter(td => td.textContent.includes('⚠')).length)).toBeGreaterThan(3);
    const phone = await answered({ branch: 'prompt_branch_3', name: 'b3-se16-area', viewport: { width: 375, height: 812 } });
    try {
      const m = await phone.page.evaluate(() => ({ page: document.documentElement.scrollWidth, view: window.innerWidth }));
      expect(m.page).toBeLessThanOrEqual(m.view);
    } finally { await phone.close(); }
  }, SLOW);
});

describe('when the backend degrades, the page says so and keeps what it has', () => {
  test('a PARTIAL report (call 2 failed) still draws the header and the Part A tables', async () => {
    const site = await answered({ branch: 'prompt_branch_1', name: 'b1-partial' });
    try {
      expect(real['b1-partial'].status).toBe('partial');
      expect(await site.page.textContent('#result-title')).toBe('Scripted title');
      expect(await site.page.$$eval('#answer-sections table.md-table', t => t.length)).toBeGreaterThanOrEqual(5);
      expect(site.pageErrors).toEqual([]);
    } finally { await site.close(); }
  }, SLOW);

  test('a rate-limit response (HTTP 429, the backend\'s real body) shows its message and the retry advice', async () => {
    const site = await answered({ branch: 'prompt_branch_1', name: 'b1-rate-limited', status: 429 });
    try {
      expect(await site.page.textContent('#result-title')).toBe('Research provider error');
      expect(await site.page.textContent('#result-summary')).toMatch(/rate-limiting/i);
      expect(await site.page.textContent('#form-status')).toMatch(/rate-limiting.*retry/i);
      expect(await site.page.isDisabled('#submit-button')).toBe(false);          // the user can try again
      expect(await headings(site.page)).toEqual(['What happened']);               // the backend's explanation section
    } finally { await site.close(); }
  }, SLOW);

  test('our own daily limit (HTTP 429, status rate_limited) says so in plain words, not "the research provider"', async () => {
    const body = { status: 'rate_limited', httpStatus: 429, scope: 'visitor', limit: 10, message: "You have used today's 10 answers. Please come back tomorrow.", title: 'Daily limit reached', summary: "You have used today's 10 answers. Please come back tomorrow." };
    const site = await answered({ branch: 'prompt_branch_1', name: 'unused', status: 429, body });
    try {
      expect(await site.page.textContent('#result-title')).toBe('Daily limit reached');
      expect(await site.page.textContent('#result-summary')).toContain("today's 10 answers");
      expect(await site.page.textContent('#form-status')).toBe("You have used today's 10 answers. Please come back tomorrow.");
      expect(await site.page.textContent('#form-status')).not.toMatch(/provider/i);
    } finally { await site.close(); }
  }, SLOW);

  test('Branch 3 with a place nobody can find shows a plain request for a postcode, not an empty answer', async () => {
    const body = { status: 'needs_postcode', httpStatus: 200, title: 'Place not found', summary: 'That could not be matched to a place in the UK, and no guess is made about where is meant. Please give a postcode instead (for example NW3 4JH), or check the spelling of the area.', scorecard: [], sections: [] };
    const site = await answered({ branch: 'prompt_branch_3', name: 'unused', status: 200, body });
    try {
      expect(await site.page.textContent('#result-title')).toBe('Place not found');
      expect(await site.page.textContent('#result-summary')).toMatch(/give a postcode instead \(for example NW3 4JH\)/);
      expect(await site.page.isDisabled('#submit-button')).toBe(false);          // the user can try again
    } finally { await site.close(); }
  }, SLOW);

  test('while an answer is on its way the page says how long it takes, shows a running timer and progress bar, and clears them when the answer arrives', async () => {
    const site = await openSite({ browser, port: server.port, respond: () => ({ status: 200, body: real['b1-redriff-primary'], delayMs: 2500 }) });
    try {
      await ask(site.page, { branch: 'prompt_branch_1', fields: F.b1 });
      await site.page.waitForSelector('#wait-panel:not([hidden])');
      expect(await site.page.isVisible('#wait-panel progress')).toBe(true);
      expect(await site.page.textContent('#wait-text')).toMatch(/usually takes about 35 seconds/);
      expect(await site.page.textContent('#wait-text')).toMatch(/keep this page open/i);
      expect(await site.page.isDisabled('#submit-button')).toBe(true);
      expect(await site.page.textContent('#form-status')).toMatch(/Researching/);
      await site.page.waitForFunction(() => /: [12] s\./.test(document.getElementById('wait-text').textContent));     // the timer is counting
      await site.page.waitForSelector('#result-card:not([hidden])');
      expect(await site.page.isHidden('#wait-panel')).toBe(true);
      expect(await site.page.isDisabled('#submit-button')).toBe(false);
    } finally { await site.close(); }
  }, SLOW);

  test('the expected time follows the question type (an area is quicker than a comparison)', async () => {
    const site = await openSite({ browser, port: server.port, respond: () => ({ status: 200, body: real['b3-se16-area'], delayMs: 1200 }) });
    try {
      await ask(site.page, { branch: 'prompt_branch_3', fields: F.b3 });
      await site.page.waitForSelector('#wait-panel:not([hidden])');
      expect(await site.page.textContent('#wait-text')).toMatch(/usually takes about 25 seconds/);
      await site.page.waitForSelector('#result-card:not([hidden])');
    } finally { await site.close(); }
  }, SLOW);

  test('Cancel stops the wait: no error card, the form is ready again, and the cancel is counted', async () => {
    const site = await openSite({ browser, port: server.port, respond: () => ({ status: 200, body: real['b1-redriff-primary'], delayMs: 8000 }) });
    try {
      await ask(site.page, { branch: 'prompt_branch_1', fields: F.b1 });
      await site.page.waitForSelector('#wait-panel:not([hidden])');
      await site.page.click('#cancel-button');
      await site.page.waitForSelector('#wait-panel', { state: 'hidden' });
      expect(await site.page.textContent('#form-status')).toMatch(/Cancelled/);
      expect(await site.page.isDisabled('#submit-button')).toBe(false);
      expect(await site.page.isHidden('#result-card')).toBe(true);                    // nothing is drawn, and certainly not a "connection problem"
      await site.page.waitForTimeout(300);
      expect(site.analytics.some(e => e.event === 'question_cancelled' && e.branch === 'prompt_branch_1')).toBe(true);
    } finally { await site.close(); }
  }, SLOW);

  test('a gateway timeout (HTTP 504) tells the user to narrow the question', async () => {
    const site = await openSite({ browser, port: server.port, respond: () => ({ status: 504, body: { status: 'timeout', title: 'Timed out', summary: 'Too slow.' } }) });
    try {
      await ask(site.page, { branch: 'prompt_branch_1', fields: F.b1 });
      await site.page.waitForSelector('#result-card:not([hidden])');
      expect(await site.page.textContent('#form-status')).toMatch(/timed out.*narrower question/i);
    } finally { await site.close(); }
  }, SLOW);

  test('an unreachable backend shows "Connection problem" and re-enables the button', async () => {
    const site = await openSite({ browser, port: server.port, respond: () => ({ abort: true }) });
    try {
      await ask(site.page, { branch: 'prompt_branch_1', fields: F.b1 });
      await site.page.waitForSelector('#result-card:not([hidden])');
      expect(await site.page.textContent('#result-title')).toBe('Connection problem');
      expect(await site.page.textContent('#form-status')).toMatch(/unavailable/i);
      expect(await site.page.isDisabled('#submit-button')).toBe(false);
    } finally { await site.close(); }
  }, SLOW);

  test('a reply that is not JSON at all does not leave the page stuck', async () => {
    const site = await openSite({ browser, port: server.port, respond: () => ({ status: 502, body: '<html>Bad gateway</html>' }) });
    try {
      await ask(site.page, { branch: 'prompt_branch_1', fields: F.b1 });
      await site.page.waitForSelector('#result-card:not([hidden])');
      expect(await site.page.isDisabled('#submit-button')).toBe(false);
    } finally { await site.close(); }
  }, SLOW);
});

describe('the verdict block at the top of an answer (platform.verdict_block)', () => {
  const order = (page) => page.$$eval('#result-title, #verdict-block, #scorecard, #summary-label, #result-summary', els => els.map(e => e.id));

  test('Branch 1: the headline, the reason and the colour bar come first; the chips sit directly under them; the old summary follows as "the short version"', async () => {
    const site = await answered({ branch: 'prompt_branch_1', name: 'b1-caterham-independent' });
    try {
      const v = real['b1-caterham-independent'].verdict;
      expect(v.headline).toBeTruthy();
      expect(await site.page.isVisible('#verdict-block')).toBe(true);
      expect(await site.page.textContent('.verdict-kicker')).toBe('Our verdict');
      expect(await site.page.textContent('#verdict-headline')).toBe(v.headline);
      expect(await site.page.textContent('#verdict-reason')).toBe(v.reason);
      expect(await site.page.getAttribute('#verdict-block', 'class')).toContain(`verdict-block--${v.tone}`);
      expect(await order(site.page)).toEqual(['result-title', 'verdict-block', 'scorecard', 'summary-label', 'result-summary']);
      expect(await site.page.textContent('#summary-label')).toBe('The short version');
      // it stands out: the headline is set much larger than the summary text
      const sizes = await site.page.evaluate(() => ({ h: parseFloat(getComputedStyle(document.getElementById('verdict-headline')).fontSize), s: parseFloat(getComputedStyle(document.querySelector('#result-summary p, #result-summary')).fontSize) }));
      expect(sizes.h).toBeGreaterThanOrEqual(sizes.s * 1.5);
      expect(await site.page.isVisible('#verdict-matters')).toBe(false);          // no note given, nothing echoed
    } finally { await site.close(); }
  }, SLOW);

  test('the colour bar follows the tone the server sent, and an unknown tone falls back to neutral', async () => {
    for (const [tone, expected] of [['good', 'good'], ['mixed', 'mixed'], ['caution', 'caution'], ['neutral', 'neutral'], ['purple', 'neutral']]) {
      const body = { ...real['b1-redriff-primary'], verdict: { headline: 'A solid choice for most families', reason: 'Because.', tone } };
      const site = await answered({ branch: 'prompt_branch_1', name: 'x', body });
      try { expect(await site.page.getAttribute('#verdict-block', 'class')).toContain(`verdict-block--${expected}`); } finally { await site.close(); }
    }
  }, SLOW * 3);

  test('what matters to the parent is echoed under the verdict when the server sends it', async () => {
    const body = { ...real['b1-redriff-primary'], verdict: { headline: 'A good fit for a creative child', reason: 'Strong arts.', tone: 'good', matters: 'creative and sporty.' } };
    const site = await answered({ branch: 'prompt_branch_1', name: 'x', body });
    try { expect(await site.page.textContent('#verdict-matters')).toBe('For you: creative and sporty.'); } finally { await site.close(); }
  }, SLOW);

  test('Branch 3 (computed verdict) and Branch 2 (neutral) show the block too', async () => {
    for (const [branch, name] of [['prompt_branch_3', 'b3-se16-area'], ['prompt_branch_2', 'b2-caterham-vs-ucs']]) {
      const site = await answered({ branch, name });
      try {
        expect(await site.page.textContent('#verdict-headline')).toBe(real[name].verdict.headline);
        expect(await site.page.getAttribute('#verdict-block', 'class')).toContain(`verdict-block--${real[name].verdict.tone}`);
      } finally { await site.close(); }
    }
  }, SLOW * 2);

  test('no verdict in the answer (the model gave none): the plain header, summary then chips, and no empty block or label', async () => {
    const { verdict, ...plain } = real['b1-redriff-primary'];
    const site = await answered({ branch: 'prompt_branch_1', name: 'x', body: plain });
    try {
      expect(await site.page.isVisible('#verdict-block')).toBe(false);
      expect(await site.page.isVisible('#summary-label')).toBe(false);
      expect(await order(site.page)).toEqual(['result-title', 'verdict-block', 'summary-label', 'result-summary', 'scorecard']);
    } finally { await site.close(); }
  }, SLOW);

  test('[flag platform.verdict_block off] the block and its label are removed from the page even if a verdict arrives', async () => {
    const site = await answered({ branch: 'prompt_branch_1', name: 'b1-redriff-primary', features: 'platform.verdict_block:off' });
    try {
      expect(await site.page.$$eval('#verdict-block, #summary-label', els => els.length)).toBe(0);
      expect(await site.page.isVisible('#result-summary')).toBe(true);
    } finally { await site.close(); }
  }, SLOW);

  test('on a phone the headline wraps and the page does not scroll sideways', async () => {
    const body = { ...real['b1-redriff-primary'], verdict: { headline: 'A solid, well-run primary school with especially strong maths results', reason: 'KS2 maths 80% against 74% nationally, and a calm, orderly school.', tone: 'good' } };
    const site = await answered({ branch: 'prompt_branch_1', name: 'x', body, viewport: { width: 390, height: 844 } });
    try { expect(await site.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true); } finally { await site.close(); }
  }, SLOW);
});

describe('the bottom feedback form stays open so several reports can be sent', () => {
  const events = (site) => site.analytics.filter(e => e.event === 'feedback_submit');

  test('after a send the form is still there, the text is cleared (the email stays), a confirmation shows, and a second report can be sent', async () => {
    const site = await answered({ branch: 'prompt_branch_1', name: 'b1-redriff-primary' });
    try {
      await site.page.fill('#feedback-text', 'first report: A5 looks wrong');
      await site.page.fill('#feedback-email', 'parent@example.com');
      await site.page.click('#feedback-submit');
      expect(await site.page.isVisible('#feedback-form-row')).toBe(true);            // the form did NOT disappear
      expect(await site.page.isVisible('#feedback-text')).toBe(true);
      expect(await site.page.inputValue('#feedback-text')).toBe('');
      expect(await site.page.inputValue('#feedback-email')).toBe('parent@example.com');
      expect(await site.page.isVisible('#feedback-thanks')).toBe(true);
      expect(await site.page.textContent('#feedback-thanks')).toMatch(/Thank you, sent/);
      expect(await site.page.getAttribute('#feedback-thanks', 'role')).toBe('status');
      expect(await site.page.isDisabled('#feedback-submit')).toBe(true);              // rests for a moment: a double click cannot send twice
      await site.page.waitForFunction(() => !document.getElementById('feedback-submit').disabled, null, { timeout: 4000 });
      await site.page.fill('#feedback-text', 'second report: the map was helpful');
      await site.page.click('#feedback-submit');
      expect(events(site)).toEqual([
        { event: 'feedback_submit', branch: 'prompt_branch_1', text: 'first report: A5 looks wrong', email: 'parent@example.com' },
        { event: 'feedback_submit', branch: 'prompt_branch_1', text: 'second report: the map was helpful', email: 'parent@example.com' },
      ]);
    } finally { await site.close(); }
  }, SLOW);

  test('a double click sends one report, not two', async () => {
    const site = await answered({ branch: 'prompt_branch_1', name: 'b1-redriff-primary' });
    try {
      await site.page.fill('#feedback-text', 'only once please');
      await site.page.dblclick('#feedback-submit');
      await site.page.waitForTimeout(300);
      expect(events(site)).toHaveLength(1);
    } finally { await site.close(); }
  }, SLOW);

  test('an empty box sends nothing, says so, and puts the cursor back in the box', async () => {
    const site = await answered({ branch: 'prompt_branch_1', name: 'b1-redriff-primary' });
    try {
      await site.page.fill('#feedback-text', '   ');
      await site.page.click('#feedback-submit');
      expect(events(site)).toHaveLength(0);
      expect(await site.page.textContent('#feedback-thanks')).toMatch(/Please write a few words first/);
      expect(await site.page.isVisible('#feedback-thanks-icon')).toBe(false);          // no tick on a warning
      expect(await site.page.evaluate(() => document.activeElement.id)).toBe('feedback-text');
      expect(await site.page.isVisible('#feedback-form-row')).toBe(true);
    } finally { await site.close(); }
  }, SLOW);

  test('the confirmation fades by itself; the form stays', async () => {
    const site = await answered({ branch: 'prompt_branch_1', name: 'b1-redriff-primary' });
    try {
      await site.page.fill('#feedback-text', 'a report');
      await site.page.click('#feedback-submit');
      expect(await site.page.isVisible('#feedback-thanks')).toBe(true);
      await site.page.waitForSelector('#feedback-thanks', { state: 'hidden', timeout: 8000 });
      expect(await site.page.isVisible('#feedback-form-row')).toBe(true);
    } finally { await site.close(); }
  }, SLOW);

  test('asking a new question clears the box and the notice', async () => {
    const site = await answered({ branch: 'prompt_branch_1', name: 'b1-redriff-primary' });
    try {
      await site.page.fill('#feedback-text', 'half written, not sent');
      await site.page.fill('#f-a', 'Another School');
      await site.page.click('#submit-button');
      await site.page.waitForFunction(() => document.getElementById('feedback-text').value === '');
      expect(await site.page.isVisible('#feedback-thanks')).toBe(false);
    } finally { await site.close(); }
  }, SLOW);
});

describe('the question widget (TD-036): question first, the branch choice inside it, inputs that fit the branch', () => {
  const open = (o = {}) => openSite({ browser, port: server.port, respond: () => ({ body: real['b1-redriff-primary'] }), ...o });
  const labels = (page) => page.$$eval('#branch-fields label', ls => ls.map(l => l.textContent.replace(/\s+/g, ' ').trim()));
  const placeholders = (page) => page.$$eval('#branch-fields input, #branch-fields textarea', fs => fs.map(f => f.placeholder));

  test('the first screen is one heading and the widget: no hero, no "three-step flow", no numbered steps', async () => {
    const site = await open({ viewport: { width: 390, height: 844 } });
    try {
      expect(await site.page.$$eval('h1', hs => hs.map(h => h.textContent))).toEqual(['Find the right school with confidence']);
      const text = await site.page.$eval('main', m => m.textContent);
      for (const gone of ['Trust-first', 'Ask the four school-choice questions', 'Three-step flow', 'Pick a question path', 'Describe the parent problem', 'Answer experience']) expect(text).not.toContain(gone);
      expect(await site.page.$$eval('.stepper, .hero', els => els.length)).toBe(0);
      // on a phone the first field and the button are both on the first screen, without scrolling
      const first = await site.page.$eval('#f-a', e => e.getBoundingClientRect().bottom);
      const button = await site.page.$eval('#submit-button', e => e.getBoundingClientRect().bottom);
      expect(first).toBeLessThan(844);
      expect(button).toBeLessThan(844);
    } finally { await site.close(); }
  }, SLOW);

  test('before the first question there is no empty "Answer" shell on the page', async () => {
    const site = await open();
    try {
      expect(await site.page.isVisible('#result-card')).toBe(false);
      expect(await site.page.$eval('#result-card', e => e.getBoundingClientRect().height)).toBe(0);
    } finally { await site.close(); }
  }, SLOW);

  test('the branch tabs sit inside the question widget, directly above its fields', async () => {
    const site = await open();
    try {
      expect(await site.page.$eval('#branch-grid', g => g.closest('.ask-card') !== null && g.compareDocumentPosition(document.getElementById('question-form')) & Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy();
      expect(await site.page.$$eval('#branch-grid [data-branch]', bs => bs.map(b => b.textContent))).toEqual(['Evaluate a school', 'Compare schools', 'Check an area']);   // Branch 4 is off by default
    } finally { await site.close(); }
  }, SLOW);

  test('each branch asks for what it needs: its own labels and its own placeholders (they do not repeat)', async () => {
    const site = await open({ features: 'branch.4:on' });
    try {
      const seen = {};
      for (const b of ['prompt_branch_1', 'prompt_branch_2', 'prompt_branch_3', 'prompt_branch_4']) {
        await site.page.click(`[data-branch="${b}"]`);
        seen[b] = { labels: await labels(site.page), placeholders: await placeholders(site.page) };
      }
      expect(seen.prompt_branch_1.labels).toEqual(['School', 'What matters to you? (optional)']);
      expect(seen.prompt_branch_2.labels).toEqual(['First school', 'Second school', 'What matters to you? (optional)']);
      expect(seen.prompt_branch_3.labels).toEqual(['Postcode or area', 'What matters to you? (optional)']);
      expect(seen.prompt_branch_4.labels).toEqual(['Your situation']);
      const firsts = Object.values(seen).map(v => v.placeholders[0]);
      expect(new Set(firsts).size).toBe(4);                                         // the placeholder changes with the branch
      expect(await site.page.textContent('#branch-hint')).toMatch(/reserve lists/i);
    } finally { await site.close(); }
  }, SLOW);

  test('the fields become the one question text the backend takes, with the optional note only when given', async () => {
    // [branch, what is typed, the one sentence, the school names sent beside it (none for an area)]
    const cases = [
      ['prompt_branch_1', { 'f-a': ' Reigate Grammar School. ' }, 'Tell me about Reigate Grammar School.', ['Reigate Grammar School']],
      ['prompt_branch_1', { 'f-a': 'Reigate Grammar School', 'f-matters': 'my daughter is creative' }, 'Tell me about Reigate Grammar School. What matters to me: my daughter is creative.', ['Reigate Grammar School']],
      ['prompt_branch_2', { 'f-a': 'Caterham School', 'f-b': 'University College School', 'f-matters': 'Music!' }, 'Compare Caterham School and University College School. What matters to me: Music!', ['Caterham School', 'University College School']],
      ['prompt_branch_3', { 'f-area': 'SE16 2TU' }, 'What are the schools like near SE16 2TU?', undefined],
    ];
    for (const [branch, fields, expected, schools] of cases) {
      const site = await open();
      try {
        await ask(site.page, { branch, fields });
        await site.page.waitForSelector('#result-card:not([hidden])');
        expect(site.requests).toEqual([schools ? { branch, question: expected, schools } : { branch, question: expected }]);
      } finally { await site.close(); }
    }
  }, SLOW * 3);

  test('what was typed survives switching tabs (the first school carries from Evaluate to Compare)', async () => {
    const site = await open();
    try {
      await site.page.fill('#f-a', 'Reigate Grammar School');
      await site.page.fill('#f-matters', 'creative and sporty');
      await site.page.click('[data-branch="prompt_branch_2"]');
      expect(await site.page.inputValue('#f-a')).toBe('Reigate Grammar School');
      expect(await site.page.inputValue('#f-matters')).toBe('creative and sporty');
      expect(await site.page.inputValue('#f-b')).toBe('');
    } finally { await site.close(); }
  }, SLOW);

  test('a missing field is named, focus goes to it, and nothing is sent', async () => {
    const site = await open();
    try {
      await site.page.click('[data-branch="prompt_branch_2"]');
      await site.page.fill('#f-a', 'Caterham School');
      await site.page.click('#submit-button');
      expect(await site.page.textContent('#form-status')).toMatch(/second school/i);
      expect(await site.page.evaluate(() => document.activeElement.id)).toBe('f-b');
      expect(site.requests).toEqual([]);
    } finally { await site.close(); }
  }, SLOW);
});

describe('the form', () => {
  test('an empty question is not sent; the user is told why and focus goes to the box', async () => {
    const site = await openSite({ browser, port: server.port, respond: () => ({ body: real['b1-redriff-primary'] }) });
    try {
      await site.page.click('#submit-button');
      expect(await site.page.textContent('#form-status')).toMatch(/name of the school/i);
      expect(await site.page.evaluate(() => document.activeElement.id)).toBe('f-a');
      expect(site.requests).toEqual([]);
    } finally { await site.close(); }
  }, SLOW);

  test('choosing a branch marks only that card selected, and the request carries that branch', async () => {
    const site = await openSite({ browser, port: server.port, features: 'branch.4:on', respond: () => ({ body: real['b1-redriff-primary'] }) });      // Branch 4 is off by default
    try {
      expect(await site.page.getAttribute('[data-branch="prompt_branch_1"]', 'aria-pressed')).toBe('true');
      await site.page.click('[data-branch="prompt_branch_4"]');
      const pressed = await site.page.$$eval('[data-branch]', cs => cs.filter(c => c.getAttribute('aria-pressed') === 'true').map(c => c.dataset.branch));
      expect(pressed).toEqual(['prompt_branch_4']);
      await site.page.fill('#question', 'Plan B for Southwark');
      await site.page.click('#submit-button');
      await site.page.waitForSelector('#result-card:not([hidden])');
      expect(site.requests[0]).toMatchObject({ branch: 'prompt_branch_4' });
    } finally { await site.close(); }
  }, SLOW);

  test('while waiting: the button is disabled and the status says it is researching; then it recovers', async () => {
    const site = await openSite({ browser, port: server.port, respond: () => ({ body: real['b1-redriff-primary'], delayMs: 800 }) });
    try {
      await ask(site.page, { branch: 'prompt_branch_1', fields: F.b1 });
      expect(await site.page.isDisabled('#submit-button')).toBe(true);
      expect(await site.page.textContent('#form-status')).toMatch(/researching/i);
      await site.page.waitForSelector('#result-card:not([hidden])');
      expect(await site.page.isDisabled('#submit-button')).toBe(false);
    } finally { await site.close(); }
  }, SLOW);

  test('asking a second question REPLACES the first answer (no duplicated sections or areas)', async () => {
    const site = await openSite({ browser, port: server.port, respond: (p) => ({ body: real[p.branch === 'prompt_branch_2' ? 'b2-caterham-vs-ucs' : 'b1-redriff-primary'] }) });
    try {
      await ask(site.page, { branch: 'prompt_branch_1', fields: F.b1 });
      await site.page.waitForSelector('#result-card:not([hidden])');
      await ask(site.page, { branch: 'prompt_branch_2', fields: F.b2 });
      await site.page.waitForFunction(() => document.querySelectorAll('#answer-sections .answer-section--stage').length === 2);
      expect(await headings(site.page)).toEqual(drawnOrder(real['b2-caterham-vs-ucs'].sections));
      expect(await groupTitles(site.page)).toEqual(['Official record', 'Academic performance', 'School life and admissions', 'Verdict and sources']);
    } finally { await site.close(); }
  }, SLOW);
});

describe('the page sends the school names exactly as typed, beside the sentence', () => {
  test('Branch 2 sends both names (lower case, unusual spelling), Branch 1 one, Branch 3 none', async () => {
    const seen = [];
    const site = await openSite({ browser, port: server.port, respond: (p) => { seen.push(p); return { body: real[p.branch === 'prompt_branch_2' ? 'b2-caterham-vs-ucs' : p.branch === 'prompt_branch_3' ? 'b3-se16-area' : 'b1-redriff-primary'] }; } });
    try {
      await ask(site.page, { branch: 'prompt_branch_2', fields: { 'f-a': 'Reigate st marys', 'f-b': 'Reigate parish' } });
      await site.page.waitForSelector('#result-card:not([hidden])');
      await ask(site.page, { branch: 'prompt_branch_1', fields: { 'f-a': '  Reigate St Mary’s Primary ' } });
      await site.page.waitForFunction(() => document.querySelector('#answer-sections .answer-group'));
      await ask(site.page, { branch: 'prompt_branch_3', fields: F.b3 });
      await site.page.waitForSelector('#result-card:not([hidden])');
      const by = (b) => seen.find(p => p.branch === b);
      expect(by('prompt_branch_2').schools).toEqual(['Reigate st marys', 'Reigate parish']);
      expect(by('prompt_branch_2').question).toMatch(/^Compare Reigate st marys and Reigate parish\./);
      expect(by('prompt_branch_1').schools).toEqual(['Reigate St Mary’s Primary']);
      expect(by('prompt_branch_3').schools).toBeUndefined();
    } finally { await site.close(); }
  }, SLOW);
});

describe('reading a long report', () => {
  let site;
  beforeAll(async () => { site = await answered({ branch: 'prompt_branch_1', name: 'b1-redriff-primary' }); }, SLOW);
  afterAll(() => site?.close());

  test('"Collapse all" closes every group (their sections are hidden) and flips to "Expand all", and back', async () => {
    expect(await site.page.textContent('#toggle-all-btn')).toBe('Collapse all');
    await site.page.click('#toggle-all-btn');
    expect(await site.page.$$eval('.answer-group', g => g.every(x => x.classList.contains('collapsed')))).toBe(true);
    expect(await site.page.$$eval('.group-toggle', b => b.every(x => x.getAttribute('aria-expanded') === 'false'))).toBe(true);
    expect(await site.page.isVisible('.answer-section .answer-section-body >> nth=0')).toBe(false);
    expect(await site.page.textContent('#toggle-all-btn')).toBe('Expand all');
    await site.page.click('#toggle-all-btn');
    expect(await site.page.$$eval('.answer-group.collapsed', a => a.length)).toBe(0);
    expect(await site.page.isVisible('.answer-section .answer-section-body >> nth=0')).toBe(true);
  });

  test('clicking one group heading closes just that group, and the all-button follows', async () => {
    await site.page.click('.group-toggle >> nth=1');
    expect(await site.page.$$eval('.answer-group.collapsed', a => a.length)).toBe(1);
    expect(await site.page.textContent('#toggle-all-btn')).toBe('Expand all');    // anything closed → offer to expand
    await site.page.click('.group-toggle >> nth=1');
    expect(await site.page.$$eval('.answer-group.collapsed', a => a.length)).toBe(0);
    expect(await site.page.textContent('#toggle-all-btn')).toBe('Collapse all');  // all open again
  });

  test('clicking a section heading closes just that section (its group stays open and the all-button does not change)', async () => {
    await site.page.click('.answer-section >> nth=1 >> h4');
    expect(await site.page.$$eval('.answer-section.collapsed', a => a.length)).toBe(1);
    expect(await site.page.$$eval('.answer-group.collapsed', a => a.length)).toBe(0);
    expect(await site.page.textContent('#toggle-all-btn')).toBe('Collapse all');
    await site.page.click('.answer-section >> nth=1 >> h4');
    expect(await site.page.$$eval('.answer-section.collapsed', a => a.length)).toBe(0);
  });

  test('section thumbs send ONE event naming the section and the rating, then thank the reader', async () => {
    const heading = await site.page.getAttribute('.answer-section >> nth=2 >> .section-feedback-mini', 'data-section');            // analytics name the section by its internal id, not the plain title on screen
    await site.page.click('.answer-section >> nth=2 >> .sfm-up');
    await site.page.click('.answer-section >> nth=2 >> .sfm-down', { force: true }).catch(() => {});   // a second vote is ignored
    await site.page.waitForSelector('.answer-section >> nth=2 >> .sfm-thanks:not([hidden])');
    const votes = site.analytics.filter(e => e.event === 'section_feedback');
    expect(votes).toEqual([{ event: 'section_feedback', branch: 'prompt_branch_1', section: heading, rating: 'up' }]);
  });

  test('the bottom feedback form sends the text and thanks the reader', async () => {
    await site.page.fill('#feedback-text', 'A5 looks wrong');
    await site.page.fill('#feedback-email', 'parent@example.com');
    await site.page.click('#feedback-submit');
    expect(await site.page.isVisible('#feedback-thanks')).toBe(true);
    expect(site.analytics.find(e => e.event === 'feedback_submit')).toMatchObject({ branch: 'prompt_branch_1', text: 'A5 looks wrong', email: 'parent@example.com' });
  });
});

describe('hostile or malformed model text cannot run code or break the page', () => {
  const evil = {
    status: 'completed',
    title: '<img src=x onerror="window.__pwned=1"> Title',
    summary: '<script>window.__pwned=1</script> Summary [a](javascript:window.__pwned=1) [ok](https://www.gov.uk/x?utm_source=chatgpt.com&a=1)',
    scorecard: [{ dimension: '<b>Dim</b>', rating: 'weird" onmouseover="window.__pwned=1', note: '[n](javascript:alert(1))' }],
    sections: [{ heading: '<svg onload="window.__pwned=1">H</svg>', flag: 'none',
      body: '<img src=x onerror="window.__pwned=1">\n\n| h1 | h2 |\n| --- | --- |\n| <b>x</b> | [bad](javascript:window.__pwned=1) |\n\n- **bold** and [cited](https://example.com/a?utm_source=openai) text\n[orphan]\nhttps://example.org/path.' }],
  };

  test('markup is shown as text, javascript: links are not links, cited links are safe and clean', async () => {
    const site = await openSite({ browser, port: server.port, respond: () => ({ body: evil }) });
    try {
      let dialogs = 0; site.page.on('dialog', d => { dialogs++; d.dismiss(); });
      await ask(site.page, { branch: 'prompt_branch_1', fields: F.b1 });
      await site.page.waitForSelector('#result-card:not([hidden])');
      expect(await site.page.evaluate(() => window.__pwned)).toBeUndefined();
      expect(dialogs).toBe(0);
      expect(await site.page.$$eval('#result-card img, #result-card script, #result-card svg, #result-card b', e => e.length)).toBe(0);
      expect(await site.page.$$eval('#result-card a[href^="javascript"]', e => e.length)).toBe(0);
      expect(await site.page.textContent('#result-title')).toContain('<img src=x');       // shown literally
      const links = await site.page.$$eval('#result-card a', as => as.map(a => ({ href: a.href, rel: a.rel, target: a.target })));
      expect(links).toEqual(expect.arrayContaining([
        { href: 'https://www.gov.uk/x?a=1', rel: 'noopener noreferrer', target: '_blank' },       // utm_source stripped
        { href: 'https://example.org/path', rel: 'noopener noreferrer', target: '_blank' },       // trailing "." not in the URL
      ]));
      expect(links.every(l => /^https?:/.test(l.href) && l.rel.includes('noopener'))).toBe(true);
      expect(site.pageErrors).toEqual([]);
    } finally { await site.close(); }
  }, SLOW);

  test('a line the server wraps in underscores is italic text, not literal underscores (but snake_case words are left alone)', async () => {
    const body = { title: 'T', sections: [{ heading: 'S', flag: 'none', body: '_Not retrieved_\n\nsome_snake_case_word stays' }] };
    const site = await openSite({ browser, port: server.port, respond: () => ({ body }) });
    try {
      await ask(site.page, { branch: 'prompt_branch_1', fields: F.b1 });
      await site.page.waitForSelector('#result-card:not([hidden])');
      expect(await site.page.$$eval('#answer-sections .answer-section-body p', ps => ps.map(p => [p.textContent, !!p.querySelector('em')])))
        .toEqual([['Not retrieved', true], ['some_snake_case_word stays', false]]);
    } finally { await site.close(); }
  }, SLOW);

  test('a response with no sections, no scorecard and no summary draws without error', async () => {
    const site = await openSite({ browser, port: server.port, respond: () => ({ body: { title: 'Bare' } }) });
    try {
      await ask(site.page, { branch: 'prompt_branch_1', fields: F.b1 });
      await site.page.waitForSelector('#result-card:not([hidden])');
      expect(await site.page.textContent('#result-title')).toBe('Bare');
      expect(await site.page.isVisible('#scorecard')).toBe(false);
      expect(await site.page.isVisible('#sections-toolbar')).toBe(false);
      expect(site.pageErrors).toEqual([]);
    } finally { await site.close(); }
  }, SLOW);
});

describe('on a phone (375 px wide) — the product is mobile-first', () => {
  const PHONE = { width: 375, height: 812 };

  test('section headings are readable: never squeezed into a few characters or broken mid-word by the thumbs', async () => {
    const site = await answered({ branch: 'prompt_branch_2', name: 'b2-caterham-vs-ucs', viewport: PHONE });
    try {
      await openAll(site.page);
      const narrow = await site.page.$$eval('#answer-sections .answer-section h4', hs => hs
        .map(h => ({ text: h.textContent, w: Math.round(h.getBoundingClientRect().width), lines: Math.round(h.getBoundingClientRect().height / parseFloat(getComputedStyle(h).lineHeight || '20')) }))
        .filter(h => h.w < 140));
      expect(narrow).toEqual([]);
      // no heading is split inside a word: with word-break normal, a longest word that fits never wraps
      const split = await site.page.$$eval('#answer-sections .answer-section h4', hs => hs.filter(h => {
        const r = document.createRange(); const t = (h.querySelector('.section-toggle') ?? h).firstChild; if (!t) return false;
        const words = t.textContent.split(/[\s\-\u2013\u2014]+/).filter(Boolean); let pos = 0;   // hyphens and dashes are legitimate break points
        return words.some(w => { r.setStart(t, t.textContent.indexOf(w, pos)); r.setEnd(t, t.textContent.indexOf(w, pos) + w.length); pos = t.textContent.indexOf(w, pos) + w.length; return r.getClientRects().length > 1; });
      }).map(h => h.textContent));
      expect(split).toEqual([]);
    } finally { await site.close(); }
  }, SLOW);

  test('on a phone the groups start closed (a short page), their headings are real buttons, Enter opens one and Space closes it; the sections inside start open', async () => {
    const site = await answered({ branch: 'prompt_branch_1', name: 'b1-redriff-primary', viewport: PHONE });
    try {
      expect(await groupTitles(site.page)).toEqual(['Official record', 'Academic performance', 'School life and admissions', 'Verdict and sources']);
      expect(await site.page.$$eval('.group-toggle', b => b.map(x => x.getAttribute('aria-expanded')))).toEqual(['false', 'false', 'false', 'false']);
      expect(await site.page.isVisible('.answer-section .answer-section-body >> nth=0')).toBe(false);
      expect(await site.page.textContent('#toggle-all-btn')).toBe('Expand all');                 // the button says what it will do
      expect(await site.page.isVisible('#answer-contents')).toBe(false);                         // on a phone the closed groups ARE the list
      expect(await site.page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThan(3200);   // a short page, not thirty screens
      await site.page.focus('#answer-sections .group-toggle');
      await site.page.keyboard.press('Enter');
      expect(await site.page.$eval('#answer-sections .group-toggle', b => b.getAttribute('aria-expanded'))).toBe('true');
      expect(await site.page.isVisible('.answer-section .answer-section-body >> nth=0')).toBe(true);
      expect(await site.page.$$eval('.answer-group:first-child .answer-section.collapsed', a => a.length)).toBe(0);
      await site.page.keyboard.press('Space');
      expect(await site.page.$eval('#answer-sections .group-toggle', b => b.getAttribute('aria-expanded'))).toBe('false');
      expect(await site.page.textContent('#toggle-all-btn')).toBe('Expand all');
    } finally { await site.close(); }
  }, SLOW);

  test('on a phone a closed section shows no thumbs; opening it shows them in its heading row, and a click reports the section to analytics without closing it', async () => {
    const site = await answered({ branch: 'prompt_branch_1', name: 'b1-redriff-primary', viewport: PHONE });
    try {
      await openAll(site.page);
      const shown = (sel) => site.page.$eval(sel, up => { const r = up.getBoundingClientRect(); return r.width > 20 && r.height > 20; });
      expect(await shown('.answer-section >> nth=1 >> .sfm-up')).toBe(true);                    // open: thumbs are there
      await site.page.click('.answer-section >> nth=1 >> .section-toggle');                      // close this one section
      expect(await site.page.$eval('.answer-section >> nth=1 >> .sfm-up', up => getComputedStyle(up.closest('.section-feedback-mini')).display)).toBe('none');
      await site.page.click('.answer-section >> nth=1 >> .section-toggle');                      // open it again
      expect(await shown('.answer-section >> nth=1 >> .sfm-down')).toBe(true);
      const heading = await site.page.getAttribute('.answer-section >> nth=1 >> .section-feedback-mini', 'data-section');
      await site.page.click('.answer-section >> nth=1 >> .sfm-down');
      expect(await site.page.$eval('.answer-section >> nth=1', a => a.classList.contains('collapsed'))).toBe(false);   // rating does not close it
      await site.page.waitForSelector('.answer-section >> nth=1 >> .sfm-thanks:not([hidden])');
      expect(site.analytics.find(e => e.event === 'section_feedback')).toEqual({ event: 'section_feedback', branch: 'prompt_branch_1', section: heading, rating: 'down' });
    } finally { await site.close(); }
  }, SLOW);

  test('wide tables on a phone: a "Swipe to compare" cue shows, the row label stays in view while the figures scroll, and the cue goes at the end', async () => {
    const site = await answered({ branch: 'prompt_branch_2', name: 'b2-caterham-vs-ucs', viewport: PHONE });
    try {
      await openAll(site.page);
      const n = await site.page.$$eval('.table-scroll.is-scrollable', t => t.length);
      expect(n).toBeGreaterThan(0);
      const first = site.page.locator('.table-scroll.is-scrollable').first();
      await first.scrollIntoViewIfNeeded();
      const cue = site.page.locator('.table-scroll.is-scrollable').first().locator('xpath=preceding-sibling::div[1]');
      expect(await cue.textContent()).toBe('Swipe to compare \u2192');
      expect(await cue.isVisible()).toBe(true);
      // scroll sideways: the first cell of a body row stays at the left edge of its box (position: sticky)
      await first.evaluate(el => { el.scrollLeft = 80; });
      await site.page.waitForTimeout(150);
      const edge = await first.evaluate(el => { const c = el.querySelector('tbody td:first-child').getBoundingClientRect(), b = el.getBoundingClientRect(); return { cell: Math.round(c.left), box: Math.round(b.left), scrolled: el.scrollLeft }; });
      expect(edge.scrolled).toBeGreaterThan(20);
      expect(Math.abs(edge.cell - edge.box)).toBeLessThanOrEqual(2);
      expect(await cue.isVisible()).toBe(false);                                            // once you have started to swipe, the hint is gone
      // it is still a table: header cells, roles and a keyboard-reachable scrolling region
      const sem = await first.evaluate(el => ({ th: el.querySelectorAll('thead th').length, role: el.querySelector('table').getAttribute('role'), tab: el.getAttribute('tabindex'), region: el.getAttribute('role'), label: !!el.getAttribute('aria-label') }));
      expect(sem).toMatchObject({ role: 'table', tab: '0', region: 'region', label: true });
      expect(sem.th).toBeGreaterThan(2);
    } finally { await site.close(); }
  }, SLOW);

  test('two-column tables on a phone become stacked label / value rows, and stay tables for a screen reader (header row hidden from the eye only)', async () => {
    const site = await answered({ branch: 'prompt_branch_1', name: 'b1-redriff-primary', viewport: PHONE });
    try {
      await openAll(site.page);
      const t = await site.page.$$eval('.md-table.cols-2', ts => ts.slice(0, 3).map(tb => {
        const td = tb.querySelector('tbody td');
        const r = tb.querySelector('thead').getBoundingClientRect(), cs = getComputedStyle(tb.querySelector('thead'));
        return { first: getComputedStyle(td).display, role: tb.getAttribute('role'), headCells: tb.querySelectorAll('thead th').length, headHidden: r.width <= 1 && r.height <= 1 && cs.position === 'absolute', label: td.getAttribute('data-label'), min: tb.getBoundingClientRect().width <= window.innerWidth };
      }));
      expect(t.length).toBeGreaterThan(0);
      for (const x of t) expect(x).toMatchObject({ first: 'block', role: 'table', headHidden: true, min: true });
      for (const x of t) { expect(x.headCells).toBe(2); expect(x.label).toBeTruthy(); }
    } finally { await site.close(); }
  }, SLOW);

  test('on a wide screen two-column tables stay ordinary tables with a visible header', async () => {
    const site = await answered({ branch: 'prompt_branch_1', name: 'b1-redriff-primary' });
    try {
      const t = await site.page.$$eval('.md-table.cols-2', ts => ts.slice(0, 3).map(tb => ({ td: getComputedStyle(tb.querySelector('tbody td')).display, th: tb.querySelector('thead th').getBoundingClientRect().width > 20 })));
      expect(t.length).toBeGreaterThan(0);
      for (const x of t) expect(x).toEqual({ td: 'table-cell', th: true });
    } finally { await site.close(); }
  }, SLOW);

  test('columns that hold only numbers are right-aligned (header too); text columns stay left', async () => {
    const site = await answered({ branch: 'prompt_branch_2', name: 'b2-caterham-vs-ucs' });
    try {
      const m = await site.page.$$eval('.md-table', ts => {
        const out = { numCols: 0, wrong: [], leftText: 0 };
        for (const tb of ts) {
          const heads = [...tb.querySelectorAll('thead th')];
          heads.forEach((th, ci) => {
            const cells = [...tb.querySelectorAll('tbody tr')].map(r => r.cells[ci]).filter(Boolean);
            if (th.classList.contains('num')) {
              out.numCols++;
              if (getComputedStyle(th).textAlign !== 'right' || cells.some(c => getComputedStyle(c).textAlign !== 'right')) out.wrong.push(th.textContent);
            } else if (ci > 0 && cells.length && cells.every(c => getComputedStyle(c).textAlign === 'left')) out.leftText++;
          });
        }
        return out;
      });
      expect(m.numCols).toBeGreaterThan(0);
      expect(m.wrong).toEqual([]);
      expect(m.leftText).toBeGreaterThan(0);
    } finally { await site.close(); }
  }, SLOW);

  test('on a wide screen the groups and their sections start open, the contents list is shown, and the button offers to collapse them', async () => {
    const site = await answered({ branch: 'prompt_branch_1', name: 'b1-redriff-primary' });
    try {
      expect(await site.page.$$eval('#answer-sections .answer-group.collapsed, #answer-sections .answer-section.collapsed', a => a.length)).toBe(0);
      expect(await site.page.isVisible('#answer-contents')).toBe(true);
      expect(await site.page.$$eval('#answer-sections .section-toggle', bs => [...new Set(bs.map(b => b.getAttribute('aria-expanded')))])).toEqual(['true']);
      expect(await site.page.textContent('#toggle-all-btn')).toBe('Collapse all');
    } finally { await site.close(); }
  }, SLOW);

  test.each([
    ['prompt_branch_1', 'b1-redriff-primary'],
    ['prompt_branch_2', 'b2-caterham-vs-ucs'],
  ])('%s: the page does not scroll sideways; wide tables scroll inside their own box', async (branch, name) => {
    const site = await answered({ branch, name, viewport: PHONE });
    try {
      const m = await site.page.evaluate(() => ({
        page: document.documentElement.scrollWidth, view: window.innerWidth,
        offenders: [...document.querySelectorAll('#result-card *')].filter(e => !e.closest('.table-scroll') && e.getBoundingClientRect().right > window.innerWidth + 1)
          .slice(0, 5).map(e => `${e.tagName}.${e.className}`),
      }));
      expect(m.offenders).toEqual([]);
      expect(m.page).toBeLessThanOrEqual(m.view);
    } finally { await site.close(); }
  }, SLOW);
});

describe('Branch 3 — header layout, C1 rating chips, housing and stations tables', () => {
  let site, c1;
  beforeAll(async () => {
    site = await answered({ branch: 'prompt_branch_3', name: 'b3-se16-area' });
    c1 = await answered({ branch: 'prompt_branch_3', name: 'b3-c1' });
  }, SLOW);
  afterAll(async () => { await site?.close(); await c1?.close(); });

  test('the header answer is paragraphs and a real bulleted list, not one block of plain text', async () => {
    const h = await site.page.$eval('#result-summary', el => ({ ps: el.querySelectorAll('p').length, lis: el.querySelectorAll('ul > li').length, strong: el.querySelector('strong')?.textContent, raw: el.textContent.includes('**') || /^\s*- /m.test(el.textContent) }));
    expect(h.ps).toBeGreaterThanOrEqual(1);
    expect(h.lis).toBe(3);
    expect(h.strong).toBe('Reality check');
    expect(h.raw).toBe(false);
  });

  test('a one-line header still draws (Branch 1 keeps its plain summary)', async () => {
    expect(await c1.page.textContent('#result-summary')).toMatch(/^Verdict paragraph\./);
  });

  test('C1: the Rating column is colour-coded, in the computed colours; other columns get no chip', async () => {
    const t = await c1.page.$$eval('#answer-sections .answer-section', as => as.filter(a => /^C1\./.test(a.querySelector('.section-feedback-mini')?.dataset.section ?? '')).flatMap(a => [...a.querySelectorAll('tbody tr')].map(r => ({ dim: r.cells[0].textContent, chip: r.cells[1].querySelector('.band-chip')?.className ?? null, text: r.cells[1].textContent, noteChip: !!r.cells[2].querySelector('.band-chip'), dimChip: !!r.cells[0].querySelector('.band-chip') }))));
    expect(t).toHaveLength(3);
    for (const r of t) { expect(r.chip).toMatch(/band-chip rating-(strong|good|mixed|weak)/); expect(r.noteChip).toBe(false); expect(r.dimChip).toBe(false); }
    expect(t.find(r => r.dim === 'Commute practicality').chip).toContain('rating-mixed');
  });

  test('B3 Housing is a table with the median, the number of sales and their share, a rough-guide marker and the explanation', async () => {
    const h = await answered({ branch: 'prompt_branch_3', name: 'b3-housing' });
    try {
      const t = await h.page.$$eval('#answer-sections .answer-section', as => as.filter(a => /^B3\./.test(a.querySelector('.section-feedback-mini')?.dataset.section ?? '')).map(a => ({ heads: [...a.querySelectorAll('thead th')].map(x => x.textContent), rows: [...a.querySelectorAll('tbody tr')].map(r => r.textContent), text: a.textContent })));
      expect(t).toHaveLength(1);
      expect(t[0].heads).toEqual(['Property type', 'Median price', 'Sales', 'Share of sales']);
      expect(t[0].rows[0]).toContain('All sales');
      expect(t[0].rows.find(r => r.startsWith('Terraced'))).toContain('few sales');
      expect(t[0].text).toMatch(/not an average of the types below it/);
    } finally { await h.close(); }
  }, SLOW);

  test('B4 Connectivity is a real table of stations with a walk column, and the "stations only" caveat is on the page', async () => {
    const t = await site.page.$$eval('#answer-sections .answer-section', as => as.filter(a => /^B4\./.test(a.querySelector('.section-feedback-mini')?.dataset.section ?? '')).map(a => ({ heads: [...a.querySelectorAll('thead th')].map(h => h.textContent), rows: a.querySelectorAll('tbody tr').length, first: a.querySelector('tbody tr')?.textContent, text: a.textContent })));
    expect(t).toHaveLength(1);
    expect(t[0].heads).toEqual(['Station', 'Type', 'Walk']);
    expect(t[0].rows).toBeGreaterThanOrEqual(4);
    expect(t[0].first).toMatch(/Canada Water/);
    expect(t[0].text).toMatch(/Stations only\./);
  });
});

describe('C1 on a phone: the Dimension / Evidence level / Notes table stacks, so no note is cut off (owner feedback: "C1 formatting looks broken")', () => {
  const PHONE = { width: 390, height: 844 };
  const c1Body = async () => {
    const live = JSON.parse((await import('fs')).readFileSync(new URL('../fixtures/c1-live-micklefield.json', import.meta.url), 'utf8'));
    const { normaliseC1Table } = await import('../../index.js');
    const c1 = normaliseC1Table([{ heading: live.heading, body: live.body, flag: 'none' }])[0];
    return { ...real['b1-redriff-primary'], sections: real['b1-redriff-primary'].sections.map(x => (/^C1\./.test(x.heading) ? { ...x, body: c1.body } : x)) };
  };

  test('at 390 px the table is no wider than the screen, every note is fully visible, and the dimension column is bold on every row', async () => {
    const site = await answered({ branch: 'prompt_branch_1', name: 'b1-redriff-primary', viewport: PHONE, body: await c1Body() });
    try {
      await openAll(site.page);
      const t = site.page.locator('table.table-stack').first();
      expect(await t.count()).toBe(1);
      expect((await t.boundingBox()).width).toBeLessThanOrEqual(390);                      // fits the screen: nothing to swipe
      expect(await site.page.$eval('table.table-stack', el => { const s = el.closest('.table-scroll'); return s.scrollWidth - s.clientWidth; })).toBeLessThanOrEqual(1);
      const notes = await site.page.$$eval('table.table-stack td:last-child', tds => tds.map(td => { const r = td.getBoundingClientRect(); return r.right <= window.innerWidth + 1 && r.left >= 0; }));
      expect(notes.length).toBeGreaterThanOrEqual(8);
      expect(notes.every(Boolean)).toBe(true);                                             // every note starts and ends inside the screen
      const weights = await site.page.$$eval('table.table-stack td:first-child', tds => tds.map(td => getComputedStyle(td).fontWeight));
      expect(new Set(weights).size).toBe(1);                                               // the same weight on every row
      expect(Number(weights[0])).toBeGreaterThanOrEqual(600);
    } finally { await site.close(); }
  }, SLOW);

  test('on a wide screen the same table stays an ordinary three-column table with its header', async () => {
    const site = await answered({ branch: 'prompt_branch_1', name: 'b1-redriff-primary', body: await c1Body() });
    try {
      expect(await site.page.$eval('table.table-stack thead', el => getComputedStyle(el).position)).not.toBe('absolute');
      expect(await site.page.$$eval('table.table-stack thead th', ths => ths.map(th => th.textContent))).toEqual(['Dimension', 'Evidence level', 'Notes']);
    } finally { await site.close(); }
  }, SLOW);
});

describe('no section name on screen starts with a letter and a number (owner feedback: remove the A/B/C prefixes and numbering)', () => {
  test.each([
    ['prompt_branch_1', 'b1-caterham-independent'],
    ['prompt_branch_2', 'b2-caterham-vs-ucs'],
    ['prompt_branch_3', 'b3-se16-area'],
  ])('%s', async (branch, name) => {
    const site = await answered({ branch, name });
    try {
      const shown = await site.page.$$eval('#answer-sections .answer-section h4', hs => hs.map(h => h.textContent.trim()));
      expect(shown.length).toBeGreaterThan(8);
      for (const h of shown) expect(h).not.toMatch(/^(?:[ABC]\d+(?:\.\d+)*|\d+)\.\s/);
      if (branch !== 'prompt_branch_3') expect(shown).toContain('Inspection Outcomes - Observations');       // an observations section is named after the section it comments on
      expect(shown.some(h => /^[ABC]\d/.test(h))).toBe(false);
    } finally { await site.close(); }
  }, SLOW);
});
