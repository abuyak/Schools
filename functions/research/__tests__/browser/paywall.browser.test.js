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

  test('the wait message for the free answer says about 10 seconds, not 35', async () => {
    const site = await openSite({ browser, port: server.port, features: 'platform.paywall:on', respond: () => ({ body: FREE(false), delayMs: 1500 }) });
    try {
      for (let i = 0; i < 50 && !site.featureRequests.length; i++) await new Promise(r => setTimeout(r, 40));
      await site.page.waitForTimeout(150);
      await ask(site.page, { branch: 'prompt_branch_1', fields: { 'f-a': 'Redriff Primary School' } });
      await site.page.waitForSelector('#wait-panel:not([hidden])');
      expect(await site.page.textContent('#wait-text')).toMatch(/about 10 seconds/);
    } finally { await site.close(); }
  }, SLOW);
});

describe('the unlock (the test site)', () => {
  flagTest('platform.paywall_test_unlock', 'on', 'the button is offered; clicking it sends the same question with the token and shows the full report under the SAME header', async () => {
    const site = await run('platform.paywall:on,platform.paywall_test_unlock:on');
    try {
      expect(await site.page.isVisible('#unlock-btn')).toBe(true);
      expect(await site.page.textContent('#gate-note')).toMatch(/test site/i);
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

  test('if the unlock fails the free answer stays, a message says so, and the button works again', async () => {
    const site = await run('platform.paywall:on,platform.paywall_test_unlock:on', { fullResponse: { status: 403, body: { status: 'unlock_invalid', error: 'That unlock is not valid for this question.' } } });
    try {
      await site.page.click('#unlock-btn');
      await site.page.waitForFunction(() => /not valid/.test(document.querySelector('#form-status').textContent));
      expect(await site.page.textContent('#answer-sections')).toContain('Ofsted grade: Good.');
      expect(await site.page.isEnabled('#unlock-btn')).toBe(true);
      expect(await site.page.isVisible('#premium-panel')).toBe(true);
    } finally { await site.close(); }
  }, SLOW);
});
