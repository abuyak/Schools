/**
 * BROWSER: platform.paywall_preview. With the feature on, the sections that will sit behind the paywall are tinted and labelled "Behind the paywall";
 * with it off, the page draws no tint and no label. Nothing is ever hidden or locked either way (same sections, same text).
 */
import { runScenario } from '../support/run-scenario.js';
import { startStaticServer, launch, openSite, ask } from '../support/site.js';

const SLOW = 120_000;
let server, browser, body1, body3;

beforeAll(async () => {
  body1 = (await runScenario('b1-redriff-primary')).body;
  body3 = (await runScenario('b3-se16-area')).body;
  server = await startStaticServer();
  browser = await launch();
}, SLOW);
afterAll(async () => { await browser?.close(); await server?.close(); });

async function answered({ features, branch = 'prompt_branch_1', body = body1, fields = { 'f-a': 'Redriff Primary School' }, viewport }) {
  const site = await openSite({ browser, port: server.port, features, viewport, respond: () => ({ status: 200, body }) });
  await ask(site.page, { branch, fields });
  await site.page.waitForSelector('#result-card:not([hidden])');
  return site;
}
const info = (page) => page.evaluate(() => ({
  paid: document.querySelectorAll('#answer-sections .answer-section--paid').length,
  tags: [...document.querySelectorAll('#answer-sections .paid-tag')].map(t => t.textContent),
  sections: document.querySelectorAll('#answer-sections .answer-section').length,
  text: document.querySelector('#answer-sections').innerText.replace(/Behind the paywall/g, '').replace(/\s+/g, ' '),
  bg: [...document.querySelectorAll('#answer-sections .answer-section--paid')].map(a => getComputedStyle(a).backgroundColor),
  freeBg: [...document.querySelectorAll('#answer-sections .answer-section:not(.answer-section--paid)')].map(a => getComputedStyle(a).backgroundColor),
  paidHeadings: [...document.querySelectorAll('#answer-sections .answer-section--paid h4')].map(h => h.textContent.trim()),
}));

describe('paywall preview', () => {
  test('[flag platform.paywall_preview on] the paid sections are tinted and labelled; free sections are not', async () => {
    const site = await answered({ features: 'platform.paywall_preview:on' });
    try {
      const i = await info(site.page);
      expect(i.paid).toBeGreaterThan(3);
      expect(i.tags).toHaveLength(i.paid);
      expect(new Set(i.tags)).toEqual(new Set(['Behind the paywall']));
      expect(new Set(i.bg)).toEqual(new Set(['rgb(232, 237, 248)']));          // --paid-bg
      expect(i.freeBg.every(c => c !== 'rgb(232, 237, 248)')).toBe(true);
      expect(i.paidHeadings).toEqual(expect.arrayContaining(['Pupil Experience', 'Admissions']));
      expect(i.paidHeadings).not.toContain('Academic Performance');           // the official record tables stay free
      expect(site.pageErrors).toEqual([]);
    } finally { await site.close(); }
  }, SLOW);

  test('[flag platform.paywall_preview off] no tint and no label (the default)', async () => {
    for (const features of ['', 'platform.paywall_preview:off']) {
      const site = await answered({ features });
      try {
        const i = await info(site.page);
        expect(i.paid).toBe(0);
        expect(i.tags).toEqual([]);
      } finally { await site.close(); }
    }
  }, SLOW);

  test('turning it on hides nothing: the same sections and the same text as with it off', async () => {
    const on = await answered({ features: 'platform.paywall_preview:on' }), off = await answered({ features: '' });
    try {
      const a = await info(on.page), b = await info(off.page);
      expect(a.sections).toBe(b.sections);
      expect(a.text).toBe(b.text);
    } finally { await on.close(); await off.close(); }
  }, SLOW);

  test('the area answer: its model-written sections are tinted, the table and shortlist built by code are not', async () => {
    const site = await answered({ features: 'platform.paywall_preview:on', branch: 'prompt_branch_3', body: body3, fields: { 'f-area': 'SE16 5LQ' } });
    try {
      const i = await info(site.page);
      expect(i.paidHeadings).toEqual(expect.arrayContaining(['Area Strengths & Weaknesses', 'Tradeoffs & Risks', 'Best Next Moves']));
      for (const h of ['Nearby Schools', 'Where to look first', 'Crime & Safety']) expect(i.paidHeadings).not.toContain(h);
    } finally { await site.close(); }
  }, SLOW);

  test('on a phone the label sits above its title and never overlaps it', async () => {
    const site = await answered({ features: 'platform.paywall_preview:on', viewport: { width: 375, height: 812 } });
    try {
      await site.page.evaluate(() => { document.querySelectorAll('.group-toggle[aria-expanded="false"]').forEach(b => b.click()); });
      const boxes = await site.page.evaluate(() => [...document.querySelectorAll('#answer-sections .answer-section--paid')].map(a => {
        const t = a.querySelector('.paid-tag').getBoundingClientRect(), h = a.querySelector('h4').getBoundingClientRect();
        return { tagBottom: t.bottom, titleTop: h.top, tagRight: t.right, view: window.innerWidth };
      }));
      expect(boxes.length).toBeGreaterThan(3);
      for (const b of boxes) { expect(b.tagBottom).toBeLessThanOrEqual(b.titleTop + 1); expect(b.tagRight).toBeLessThanOrEqual(b.view); }
    } finally { await site.close(); }
  }, SLOW);

  test('on a phone the labels do not make the page scroll sideways', async () => {
    const site = await answered({ features: 'platform.paywall_preview:on', viewport: { width: 375, height: 812 } });
    try {
      const m = await site.page.evaluate(() => ({ page: document.documentElement.scrollWidth, view: window.innerWidth }));
      expect(m.page).toBeLessThanOrEqual(m.view);
    } finally { await site.close(); }
  }, SLOW);
});
