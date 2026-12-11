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

describe('the fake door (price buttons that only count)', () => {
  const OPTIONS = [{ id: 'single', title: '1 full report', price: '£1', note: '' }, { id: 'pack5', title: '5 full reports', price: '£4', note: '80p each' }, { id: 'pack40', title: '40 full reports', price: '£15', note: 'valid for 12 months' }];
  const withOptions = { ...FREE(false), options: OPTIONS, gate: { note: 'Full reports are not on sale yet. Which would you buy? Nothing is charged.' } };
  async function open(features, body) {
    const site = await openSite({ browser, port: server.port, features, respond: () => ({ body }) });
    for (let i = 0; i < 50 && !site.featureRequests.length; i++) await new Promise(r => setTimeout(r, 40));
    await site.page.waitForTimeout(150);
    await ask(site.page, { branch: 'prompt_branch_1', fields: { 'f-a': 'Redriff Primary School' } });
    await site.page.waitForSelector('#result-card:not([hidden])');
    return site;
  }

  flagTest('platform.paywall_fake_door', 'on', 'the three offers are shown with their prices; choosing one is counted, says plainly that nothing was charged, and sends no research request', async () => {
    const site = await open('platform.paywall:on,platform.paywall_fake_door:on', withOptions);
    try {
      expect(await site.page.locator('.price-option').count()).toBe(3);
      expect(await site.page.textContent('#price-options')).toMatch(/£1.*1 full report.*£4.*5 full reports.*80p each.*£15.*40 full reports.*valid for 12 months/s);
      expect(await site.page.isVisible('#unlock-btn')).toBe(false);        // no unlock: nothing can be opened
      await site.page.click('[data-option="pack5"]');
      await site.page.waitForFunction(() => /Thanks, noted/.test(document.querySelector('#gate-note').textContent));
      expect(await site.page.textContent('#gate-note')).toBe('Thanks, noted: 5 full reports for £4. Full reports are not on sale yet, and nothing was charged.');
      const events = site.analytics.filter(a => a.event === 'unlock_interest');
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ event: 'unlock_interest', branch: 'prompt_branch_1', section: 'pack5' });
      expect(await site.page.locator('.price-option:disabled').count()).toBe(3);      // one choice per answer
      expect(await site.page.locator('.price-option.is-chosen').count()).toBe(1);
      await site.page.click('[data-option="single"]', { force: true, timeout: 1000 }).catch(() => {});
      expect(site.analytics.filter(a => a.event === 'unlock_interest')).toHaveLength(1);
      expect(site.requests).toHaveLength(1);                               // only the question: choosing an offer is not a request for a report
      expect(site.pageErrors).toEqual([]);
    } finally { await site.close(); }
  }, SLOW);

  flagTest('platform.paywall_fake_door', 'off', 'no offers are drawn', async () => {
    const site = await open('platform.paywall:on', FREE(false));
    try {
      expect(await site.page.locator('.price-option').count()).toBe(0);
      expect(await site.page.isVisible('#price-options')).toBe(false);
    } finally { await site.close(); }
  }, SLOW);

  test('the offers fit a phone: three full-width choices, no sideways scroll', async () => {
    const site = await openSite({ browser, port: server.port, features: 'platform.paywall:on,platform.paywall_fake_door:on', viewport: { width: 390, height: 800 }, respond: () => ({ body: withOptions }) });
    try {
      for (let i = 0; i < 50 && !site.featureRequests.length; i++) await new Promise(r => setTimeout(r, 40));
      await site.page.waitForTimeout(150);
      await ask(site.page, { branch: 'prompt_branch_1', fields: { 'f-a': 'Redriff Primary School' } });
      await site.page.waitForSelector('.price-option');
      const m = await site.page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, h: [...document.querySelectorAll('.price-option')].map(b => b.getBoundingClientRect().height) }));
      expect(m.sw).toBeLessThanOrEqual(m.cw);
      for (const h of m.h) expect(h).toBeGreaterThanOrEqual(48);
    } finally { await site.close(); }
  }, SLOW);
});

describe('what is held back from a free area answer', () => {
  test('the panel names the held-back official figures under what the full report adds', async () => {
    const body = { ...FREE(false), locked: ['Area Profile', 'Crime & Safety', 'Housing', 'Connectivity'] };
    const site = await openSite({ browser, port: server.port, features: 'platform.paywall:on', respond: () => ({ body }) });
    try {
      for (let i = 0; i < 50 && !site.featureRequests.length; i++) await new Promise(r => setTimeout(r, 40));
      await site.page.waitForTimeout(150);
      await ask(site.page, { branch: 'prompt_branch_1', fields: { 'f-a': 'Redriff Primary School' } });
      await site.page.waitForSelector('#premium-panel:not([hidden])');
      const text = await site.page.textContent('#premium-points');
      expect(text).toContain('Where pupils go next');                                         // what the research adds
      for (const t of ['Area Profile', 'Crime & Safety', 'Housing', 'Connectivity']) expect(text).toContain(`${t} (the official figures)`);
      expect(site.pageErrors).toEqual([]);
    } finally { await site.close(); }
  }, SLOW);
});

