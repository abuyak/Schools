/**
 * BROWSER — feature flags on the real page (web/app.js + feature-defaults.js), with the "server" answering GET /api/features.
 * Titles carry [flag <id> on] / [flag <id> off]: __tests__/unit/feature-coverage.test.js fails if a feature has neither.
 * OFF means REMOVED from the page (not just hidden) and its analytics are not sent.
 */
import { startStaticServer, launch, openSite, ask } from '../support/site.js';
import { flagTest } from '../support/flag-test.js';

const SLOW = 120_000;
const REPORT = { status: 'completed', httpStatus: 200, title: 'T', summary: 'A verdict.', scorecard: [], sections: [{ heading: 'A1. Direct Answer', body: 'Something useful.', flag: 'none' }, { heading: 'B2. Crime & Safety', body: 'Some facts.', flag: 'none' }] };
let server, browser;
beforeAll(async () => { server = await startStaticServer(); browser = await launch(); }, SLOW);
afterAll(async () => { await browser?.close(); await server?.close(); });

/** Opens the page with the server's FEATURES setting, optionally asks one question, and waits for the page to have heard the flags. */
async function open(features = '', { featuresMode, ask: q = false, branch = 'prompt_branch_3', viewport } = {}) {
  const site = await openSite({ browser, port: server.port, features, featuresMode, viewport, respond: () => ({ body: REPORT }) });
  await until(() => site.featureRequests.length >= 1);
  await site.page.waitForTimeout(150);                              // let applyFeatures() run
  if (q) {
    await ask(site.page, { branch, fields: { 'f-area': 'SE16 5LQ' } });
    await site.page.waitForSelector('#result-card:not([hidden])');
  }
  return site;
}
async function until(fn, ms = 4000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise(r => setTimeout(r, 40)); } return false; }
const count = (page, sel) => page.locator(sel).count();
const names = (site) => site.analytics.map(a => a.event);

const cardOn = (n) => async () => {
  const id = `prompt_branch_${n}`;
  const site = await open(`branch.${n}:on`);      // Branch 4 is off by default, so "on" is stated
  try {
    expect(await count(site.page, `[data-branch="${id}"]`)).toBe(1);
    await site.page.click(`[data-branch="${id}"]`);
    expect(await site.page.inputValue('#branch-input')).toBe(id);
  } finally { await site.close(); }
};
const cardOff = (n) => async () => {
  const id = `prompt_branch_${n}`;
  const site = await open(n === 4 ? 'branch.4:off' : `branch.${n}:off,branch.4:on`);      // always three cards left
  try {
    expect(await count(site.page, `[data-branch="${id}"]`)).toBe(0);
    expect(await count(site.page, '[data-branch]')).toBe(3);
    const chosen = await site.page.inputValue('#branch-input');
    expect(chosen).not.toBe(id);
    expect(await count(site.page, `[data-branch="${chosen}"].is-selected`)).toBe(1);
    expect(site.pageErrors).toEqual([]);
  } finally { await site.close(); }
};
describe('a branch is a feature: its question card', () => {
  flagTest('branch.1', 'on', 'its card is on the page and choosing it selects it', cardOn(1), SLOW);
  flagTest('branch.1', 'off', 'its card is REMOVED (not hidden), the other three stay, one of them is selected', cardOff(1), SLOW);
  flagTest('branch.2', 'on', 'its card is on the page and choosing it selects it', cardOn(2), SLOW);
  flagTest('branch.2', 'off', 'its card is REMOVED (not hidden), the other three stay, one of them is selected', cardOff(2), SLOW);
  flagTest('branch.3', 'on', 'its card is on the page and choosing it selects it', cardOn(3), SLOW);
  flagTest('branch.3', 'off', 'its card is REMOVED (not hidden), the other three stay, one of them is selected', cardOff(3), SLOW);
  flagTest('branch.4', 'on', 'its card is on the page and choosing it selects it', cardOn(4), SLOW);
  flagTest('branch.4', 'off', 'its card is REMOVED (not hidden), the other three stay, one of them is selected', cardOff(4), SLOW);
});

describe('the branch cards share the full width, whatever number is switched on', () => {
  const widths = async (site) => site.page.$$eval('#branch-grid', ([g]) => {
    const gb = g.getBoundingClientRect();
    const cs = [...g.querySelectorAll('[data-branch]')].map(c => c.getBoundingClientRect());
    return { gridLeft: gb.left, gridRight: gb.right, cards: cs.map(c => ({ left: c.left, right: c.right, top: c.top, width: c.width })) };
  });
  test('three tabs on a desktop-width page: one row, equal width, the row fills the frame edge to edge (within the control padding)', async () => {
    const site = await open('branch.4:off');
    try {
      const { gridLeft, gridRight, cards } = await widths(site);
      expect(cards).toHaveLength(3);
      expect(new Set(cards.map(c => Math.round(c.top))).size).toBe(1);                  // one row
      expect(Math.abs(cards[0].left - gridLeft)).toBeLessThan(8);
      expect(Math.abs(cards[2].right - gridRight)).toBeLessThan(8);                      // no empty fourth slot
      expect(Math.max(...cards.map(c => c.width)) - Math.min(...cards.map(c => c.width))).toBeLessThan(1.5);
    } finally { await site.close(); }
  }, SLOW);
  test('two cards fill the row too, and four still do', async () => {
    for (const [setting, n] of [['branch.3:off,branch.4:off', 2], ['branch.4:on', 4]]) {
      const site = await open(setting);
      try {
        const { gridRight, cards } = await widths(site);
        expect(cards).toHaveLength(n);
        expect(Math.abs(cards[n - 1].right - gridRight)).toBeLessThan(8);
      } finally { await site.close(); }
    }
  }, SLOW);
  test('on a tablet and on a phone the tabs stay on one row and still fill the frame', async () => {
    for (const width of [700, 390]) {
      const site = await open('branch.4:off', { viewport: { width, height: 900 } });
      try {
        const { gridLeft, gridRight, cards } = await widths(site);
        expect(cards).toHaveLength(3);
        expect(new Set(cards.map(c => Math.round(c.top))).size).toBe(1);                 // one row
        expect(Math.abs(cards[0].left - gridLeft)).toBeLessThan(8);                      // inside the segmented control's own padding
        expect(Math.abs(cards[2].right - gridRight)).toBeLessThan(8);
        expect(await site.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);   // no sideways scroll
      } finally { await site.close(); }
    }
  }, SLOW);
});

test('with every branch off the page says so plainly and offers no form', async () => {
  const site = await open('branch.1:off,branch.2:off,branch.3:off,branch.4:off');
  try {
    expect(await count(site.page, '[data-branch]')).toBe(0);
    expect(await site.page.textContent('#branch-grid')).toMatch(/No question paths are available right now/);
    expect(await site.page.isVisible('#question-form')).toBe(false);
    expect(site.pageErrors).toEqual([]);
  } finally { await site.close(); }
}, SLOW);

describe('platform.analytics', () => {
  test('[flag platform.analytics on] branch chosen, question sent and result shown are reported', async () => {
    const site = await open('', { ask: true });
    try {
      await until(() => names(site).includes('result_rendered'));
      expect(names(site)).toEqual(expect.arrayContaining(['branch_selected', 'question_submitted', 'result_rendered']));
    } finally { await site.close(); }
  }, SLOW);

  test('[flag platform.analytics off] NOTHING is sent for those three, the page still works, and the feedback form still can report', async () => {
    const site = await open('platform.analytics:off', { ask: true });
    try {
      await site.page.waitForTimeout(400);
      expect(names(site).filter(e => ['branch_selected', 'question_submitted', 'result_rendered'].includes(e))).toEqual([]);
      expect(await site.page.textContent('#result-title')).toBe('T');
      await site.page.fill('#feedback-text', 'still works');
      await site.page.click('#feedback-submit');
      await until(() => names(site).includes('feedback_submit'));
      expect(names(site)).toEqual(['feedback_submit']);
    } finally { await site.close(); }
  }, SLOW);
});

describe('platform.feedback_form', () => {
  test('[flag platform.feedback_form on] the form is there and sends the text', async () => {
    const site = await open('', { ask: true });
    try {
      expect(await count(site.page, '#feedback-panel')).toBe(1);
      await site.page.fill('#feedback-text', 'B4 was useful');
      await site.page.click('#feedback-submit');
      await until(() => names(site).includes('feedback_submit'));
      expect(site.analytics.find(a => a.event === 'feedback_submit')).toMatchObject({ text: 'B4 was useful' });
    } finally { await site.close(); }
  }, SLOW);

  test('[flag platform.feedback_form off] the form is REMOVED and no feedback is sent; thumbs and analytics carry on', async () => {
    const site = await open('platform.feedback_form:off', { ask: true });
    try {
      expect(await count(site.page, '#feedback-panel')).toBe(0);
      expect(await count(site.page, '#feedback-submit')).toBe(0);
      await until(() => names(site).includes('result_rendered'));
      expect(names(site)).not.toContain('feedback_submit');
      expect(await count(site.page, '.sfm-btn')).toBeGreaterThan(0);
    } finally { await site.close(); }
  }, SLOW);
});

describe('platform.section_feedback', () => {
  test('[flag platform.section_feedback on] each section has thumbs, and a click reports the section', async () => {
    const site = await open('', { ask: true });
    try {
      expect(await count(site.page, '.sfm-btn')).toBeGreaterThan(0);
      await site.page.locator('.sfm-btn').first().click();
      await until(() => names(site).includes('section_feedback'));
      expect(site.analytics.find(a => a.event === 'section_feedback')).toMatchObject({ section: 'A1. Direct Answer' });
    } finally { await site.close(); }
  }, SLOW);

  test('[flag platform.section_feedback off] no thumbs are drawn on any section; the sections themselves still are; the feedback form stays', async () => {
    const site = await open('platform.section_feedback:off', { ask: true });
    try {
      expect(await count(site.page, '.sfm-btn')).toBe(0);
      expect(await count(site.page, '.answer-section')).toBe(2);
      expect(await count(site.page, '#feedback-panel')).toBe(1);
      await site.page.waitForTimeout(300);
      expect(names(site)).not.toContain('section_feedback');
    } finally { await site.close(); }
  }, SLOW);
});

describe('platform.paywall', () => {
  test('[flag platform.paywall on] the panel is shown with a FREE answer (more in paywall.browser.test.js)', async () => {
    const site = await openSite({ browser, port: server.port, features: 'platform.paywall:on', respond: () => ({ body: { ...REPORT, free: true, premiumPoints: ['What parents say'], gate: { note: 'The full report is not on sale yet.' } } }) });
    try {
      await until(() => site.featureRequests.length >= 1);
      await site.page.waitForTimeout(150);
      await ask(site.page, { branch: 'prompt_branch_3', fields: { 'f-area': 'SE16 5LQ' } });
      await site.page.waitForSelector('#result-card:not([hidden])');
      expect(await count(site.page, '#premium-panel')).toBe(1);
      expect(await site.page.isVisible('#premium-panel')).toBe(true);
    } finally { await site.close(); }
  }, SLOW);

  test('[flag platform.paywall off] the panel is REMOVED from the page (it is off by default)', async () => {
    const site = await open('', { ask: true });
    try {
      expect(await count(site.page, '#premium-panel')).toBe(0);
      expect(site.pageErrors).toEqual([]);
    } finally { await site.close(); }
  }, SLOW);
});

describe('when the server cannot be asked', () => {
  test('GET /api/features failing → the page uses its built-in defaults: the three default cards (Branch 4 is off by default), feedback and thumbs, analytics, no paywall', async () => {
    const site = await open('branch.3:off', { featuresMode: 'fail', ask: true });      // the server WOULD say branch 3 is off, but cannot be reached
    try {
      expect(await count(site.page, '[data-branch]')).toBe(3);
      expect(await count(site.page, '[data-branch="prompt_branch_4"]')).toBe(0);
      expect(await count(site.page, '#feedback-panel')).toBe(1);
      expect(await count(site.page, '.sfm-btn')).toBeGreaterThan(0);
      expect(await count(site.page, '#premium-panel')).toBe(0);
      await until(() => names(site).includes('result_rendered'));
      expect(names(site)).toEqual(expect.arrayContaining(['branch_selected', 'question_submitted', 'result_rendered']));
      expect(site.pageErrors).toEqual([]);
    } finally { await site.close(); }
  }, SLOW);

  test('the page asks the server once, at load, and sends no research request until the user asks', async () => {
    const site = await open('');
    try { expect(site.featureRequests).toHaveLength(1); expect(site.requests).toEqual([]); } finally { await site.close(); }
  }, SLOW);
});
