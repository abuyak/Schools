/**
 * BROWSER: the free answer and the unlock on the real page. The "server" answers a free answer to a question and the full one to the same
 * question sent again with the unlock token (what index.js does under platform.paywall).
 */
import { startStaticServer, launch, openSite, ask } from '../support/site.js';
import { flagTest } from '../support/flag-test.js';

const SLOW = 120_000;
let server, browser;
beforeAll(async () => { server = await startStaticServer(); browser = await launch(); }, SLOW);
afterAll(async () => { await browser?.close(); await server?.close(); });

const HEAD = { title: 'Redriff Primary School', summary: 'The free summary.', scorecard: [{ dimension: 'Inspection', rating: 'strong', note: 'Top grade.' }] };
const TABLE = { heading: 'A2. Inspection Outcomes', title: 'Inspection Outcomes', body: 'Ofsted grade: Good.', flag: 'none' };
const FREE = (available) => ({ status: 'completed', httpStatus: 200, free: true, ...HEAD, sections: [TABLE], premiumPoints: ['What parents say', 'Where pupils go next'], gate: { note: available ? 'Test site: the unlock is free here.' : 'The full report is not on sale yet.' }, unlock: { token: 'v1.tok.sig', available } });
const FULL = { status: 'completed', httpStatus: 200, title: 'A different title', summary: 'A different summary.', scorecard: [], sections: [TABLE, { heading: 'B1. Pupil Experience', title: 'Pupil Experience', body: 'Pupils are happy.', flag: 'none', paid: true }] };

async function run(features, { available = true, fullResponse = { body: FULL } } = {}) {
  const site = await openSite({ browser, port: server.port, features, respond: (p) => (p._unlock ? fullResponse : { body: FREE(available) }) });
  for (let i = 0; i < 50 && !site.featureRequests.length; i++) await new Promise(r => setTimeout(r, 40));
  await site.page.waitForTimeout(150);
  await ask(site.page, { branch: 'prompt_branch_1', fields: { 'f-a': 'Redriff Primary School' } });
  await site.page.waitForSelector('#result-card:not([hidden])');
  return site;
}

describe('the free answer', () => {
  flagTest('platform.paywall', 'on', 'shows the header and the tables, the list of what the full report adds, and no paid section', async () => {
    const site = await run('platform.paywall:on', { available: false });
    try {
      expect(await site.page.textContent('#result-title')).toBe('Redriff Primary School');
      expect(await site.page.textContent('#answer-sections')).toContain('Ofsted grade: Good.');
      expect(await site.page.isVisible('#premium-panel')).toBe(true);
      expect(await site.page.textContent('#premium-points')).toContain('Where pupils go next');
      expect(await site.page.textContent('#gate-note')).toMatch(/not on sale/);
      expect(await site.page.isVisible('#unlock-btn')).toBe(false);        // nothing to click when the unlock is not on offer
      expect(site.requests).toHaveLength(1);
      expect(site.pageErrors).toEqual([]);
    } finally { await site.close(); }
  }, SLOW);

  flagTest('platform.paywall', 'off', 'the panel is REMOVED (it is off by default) and the answer is drawn as before', async () => {
    const site = await openSite({ browser, port: server.port, features: '', respond: () => ({ body: FULL }) });
    try {
      for (let i = 0; i < 50 && !site.featureRequests.length; i++) await new Promise(r => setTimeout(r, 40));
      await site.page.waitForTimeout(150);
      await ask(site.page, { branch: 'prompt_branch_1', fields: { 'f-a': 'Redriff Primary School' } });
      await site.page.waitForSelector('#result-card:not([hidden])');
      expect(await site.page.locator('#premium-panel').count()).toBe(0);
      expect(await site.page.textContent('#answer-sections')).toContain('Pupils are happy.');
      expect(site.pageErrors).toEqual([]);
    } finally { await site.close(); }
  }, SLOW);

  test('the wait message for the free answer says about 15 seconds, not 35', async () => {
    const site = await openSite({ browser, port: server.port, features: 'platform.paywall:on', respond: () => ({ body: FREE(false), delayMs: 1500 }) });
    try {
      for (let i = 0; i < 50 && !site.featureRequests.length; i++) await new Promise(r => setTimeout(r, 40));
      await site.page.waitForTimeout(150);
      await ask(site.page, { branch: 'prompt_branch_1', fields: { 'f-a': 'Redriff Primary School' } });
      await site.page.waitForSelector('#wait-panel:not([hidden])');
      expect(await site.page.textContent('#wait-text')).toMatch(/about 15 seconds/);
    } finally { await site.close(); }
  }, SLOW);
});

describe('the unlock (the test site)', () => {
  flagTest('platform.paywall_test_unlock', 'on', 'the button is offered; clicking it sends the same question with the token and shows the full report under the SAME header', async () => {
    const site = await run('platform.paywall:on,platform.paywall_test_unlock:on');
    try {
      expect(await site.page.isVisible('#unlock-btn')).toBe(true);
      expect(await site.page.textContent('#gate-note')).toMatch(/test site/i);
      expect((await site.page.textContent('#unlock-btn')).trim()).toBe('Unlock your full report');
      await site.page.click('#unlock-btn');
      await site.page.waitForFunction(() => document.querySelector('#answer-sections').textContent.includes('Pupils are happy.'));
      expect(site.requests).toHaveLength(2);
      expect(site.requests[1]._unlock).toBe('v1.tok.sig');
      expect(site.requests[1].question).toBe(site.requests[0].question);
      expect(site.requests[1].branch).toBe(site.requests[0].branch);
      expect(await site.page.textContent('#result-title')).toBe('Redriff Primary School');          // the header the reader already read stays
      expect(await site.page.textContent('#result-summary')).toContain('The free summary.');
      expect(await site.page.isVisible('#premium-panel')).toBe(false);                               // nothing left to unlock
      expect(site.analytics.map(a => a.event)).toEqual(expect.arrayContaining(['unlock_clicked', 'unlock_rendered']));
      expect(site.pageErrors).toEqual([]);
    } finally { await site.close(); }
  }, SLOW);

  flagTest('platform.paywall_test_unlock', 'off', 'no button, and nothing a visitor can click sends an unlock', async () => {
    const site = await run('platform.paywall:on', { available: false });
    try {
      expect(await site.page.isVisible('#unlock-btn')).toBe(false);
      expect(site.requests.every(r => r._unlock === undefined)).toBe(true);
    } finally { await site.close(); }
  }, SLOW);

  test('after the click there is a running timer and a progress bar right in the panel, in place of the button, until the full report arrives', async () => {
    const site = await run('platform.paywall:on,platform.paywall_test_unlock:on', { fullResponse: { body: FULL, delayMs: 2500 } });
    try {
      await site.page.click('#unlock-btn');
      await site.page.waitForSelector('#unlock-progress:not([hidden])');
      expect(await site.page.isVisible('#unlock-btn')).toBe(false);
      expect(await site.page.isVisible('#unlock-progress progress')).toBe(true);
      expect(await site.page.textContent('#unlock-text')).toMatch(/^Researching your full report: \d+ s\. This usually takes about 30 seconds\./);
      await site.page.waitForFunction(() => /: [1-9]\d* s\./.test(document.querySelector('#unlock-text').textContent));      // the timer counts up
      expect(await site.page.isVisible('#unlock-cancel')).toBe(true);
      // it is on screen: the page scrolled the panel into view
      const box = await site.page.locator('#unlock-progress').boundingBox();
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(900);
      await site.page.waitForFunction(() => document.querySelector('#answer-sections').textContent.includes('Pupils are happy.'));
      expect(await site.page.isVisible('#unlock-progress')).toBe(false);
    } finally { await site.close(); }
  }, SLOW);

  test('Cancel in the panel stops the wait and brings the button back', async () => {
    const site = await run('platform.paywall:on,platform.paywall_test_unlock:on', { fullResponse: { body: FULL, delayMs: 8000 } });
    try {
      await site.page.click('#unlock-btn');
      await site.page.waitForSelector('#unlock-progress:not([hidden])');
      await site.page.click('#unlock-cancel');
      await site.page.waitForSelector('#unlock-btn:not([hidden])');
      expect(await site.page.isVisible('#unlock-progress')).toBe(false);
      expect(await site.page.textContent('#gate-note')).toMatch(/Cancelled/);
      expect(await site.page.textContent('#answer-sections')).toContain('Ofsted grade: Good.');       // the free answer is still there
    } finally { await site.close(); }
  }, SLOW);

  test('the unlock button is unmistakably a button: bright, large, full width, with a visible edge (desktop and phone)', async () => {
    for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 800 }]) {
      const site = await openSite({ browser, port: server.port, features: 'platform.paywall:on,platform.paywall_test_unlock:on', viewport, respond: () => ({ body: FREE(true) }) });
      try {
        for (let i = 0; i < 50 && !site.featureRequests.length; i++) await new Promise(r => setTimeout(r, 40));
        await site.page.waitForTimeout(150);
        await ask(site.page, { branch: 'prompt_branch_1', fields: { 'f-a': 'Redriff Primary School' } });
        await site.page.waitForSelector('#unlock-btn:not([hidden])');
        const look = await site.page.evaluate(() => {
          const b = document.getElementById('unlock-btn'); const c = getComputedStyle(b); const pc = getComputedStyle(b.parentElement); const inner = b.parentElement.clientWidth - parseFloat(pc.paddingLeft) - parseFloat(pc.paddingRight); const r = b.getBoundingClientRect();
          return { bg: c.backgroundColor, border: c.borderTopWidth, font: parseFloat(c.fontSize), weight: Number(c.fontWeight), height: r.height, widthShare: r.width / inner, panelBg: getComputedStyle(b.parentElement).backgroundImage };
        });
        expect(look.bg).toBe('rgb(168, 83, 42)');            // the accent: not the dark ink that blended into the dark panel
        expect(parseFloat(look.border)).toBeGreaterThanOrEqual(2);
        expect(look.font).toBeGreaterThanOrEqual(17);
        expect(look.weight).toBeGreaterThanOrEqual(700);
        expect(look.height).toBeGreaterThanOrEqual(48);       // a comfortable tap target
        expect(look.widthShare).toBeGreaterThan(0.95);          // the full width of the panel's text column
        expect(site.pageErrors).toEqual([]);
      } finally { await site.close(); }
    }
  }, SLOW);

  test('if the unlock fails the free answer stays, the reason is said in the panel, and the button comes back', async () => {
    const site = await run('platform.paywall:on,platform.paywall_test_unlock:on', { fullResponse: { status: 403, body: { status: 'unlock_invalid', error: 'That unlock is not valid for this question.' } } });
    try {
      await site.page.click('#unlock-btn');
      await site.page.waitForFunction(() => /not valid/.test(document.querySelector('#gate-note').textContent));
      expect(await site.page.textContent('#answer-sections')).toContain('Ofsted grade: Good.');
      expect(await site.page.isVisible('#unlock-btn')).toBe(true);
      expect(await site.page.isEnabled('#unlock-btn')).toBe(true);
      expect(await site.page.isVisible('#premium-panel')).toBe(true);
    } finally { await site.close(); }
  }, SLOW);
});
