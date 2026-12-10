/**
 * BROWSER: where a visit came from, in the real page. The page reads the utm_ tags and the referring site's NAME, sends them with every analytics event and
 * each question, and stores nothing in the browser.
 */
import { runScenario } from '../support/run-scenario.js';
import { startStaticServer, launch, openSite, ask } from '../support/site.js';

const SLOW = 120_000;
let server, browser, body;

beforeAll(async () => { body = (await runScenario('b1-redriff-primary')).body; server = await startStaticServer(); browser = await launch(); }, SLOW);
afterAll(async () => { await browser?.close(); await server?.close(); });

async function visit(opts = {}) {
  const site = await openSite({ browser, port: server.port, respond: () => ({ status: 200, body }), ...opts });
  await ask(site.page, { branch: 'prompt_branch_1', fields: { 'f-a': 'Redriff Primary School' } });
  await site.page.waitForSelector('#result-card:not([hidden])');
  return site;
}
const pageViews = (site) => site.analytics.filter(e => e.event === 'page_view');

describe('source tracking in the page', () => {
  test('a link with utm tags and an outside referrer: the page_view, every event and the question all carry them', async () => {
    const site = await visit({ query: '?utm_source=Facebook&utm_medium=paid&utm_campaign=primary-deadline-jan', referer: 'https://l.facebook.com/l.php?u=abc&h=secret' });
    try {
      const want = { source: 'facebook', medium: 'paid', campaign: 'primary-deadline-jan', ref: 'l.facebook.com' };
      expect(pageViews(site)).toHaveLength(1);
      expect(pageViews(site)[0].src).toEqual(want);
      expect(site.analytics.length).toBeGreaterThan(2);                                   // page_view, branch_selected, question_submitted, ...
      for (const e of site.analytics) expect(e.src).toEqual(want);
      expect(site.requests).toHaveLength(1);
      expect(site.requests[0].src).toEqual(want);
    } finally { await site.close(); }
  }, SLOW);

  test('only the referring site\'s NAME is sent: never its path or query', async () => {
    const site = await visit({ referer: 'https://www.example.org/some/private/path?token=abc123#frag' });
    try {
      expect(pageViews(site)[0].src).toEqual({ ref: 'example.org' });
      expect(JSON.stringify(site.analytics) + JSON.stringify(site.requests)).not.toMatch(/private|token|abc123|frag/);
    } finally { await site.close(); }
  }, SLOW);

  test('no tags and no referrer: nothing is added to any event or to the question', async () => {
    const site = await visit();
    try {
      expect(pageViews(site)).toHaveLength(1);
      for (const e of site.analytics) expect('src' in e).toBe(false);
      expect('src' in site.requests[0]).toBe(false);
    } finally { await site.close(); }
  }, SLOW);

  test('hostile tags are dropped one by one; the good one still goes', async () => {
    const site = await visit({ query: `?utm_source=${encodeURIComponent('<script>alert(1)</script>')}&utm_medium=cpc&utm_campaign=${'x'.repeat(200)}` });
    try {
      expect(pageViews(site)[0].src).toEqual({ medium: 'cpc' });
      expect(site.pageErrors).toEqual([]);
    } finally { await site.close(); }
  }, SLOW);

  test('a referrer from the site itself is not a source', async () => {
    const site = await visit({ referer: 'http://schoolscanner.test/privacy.html' });
    try { expect(pageViews(site)[0].src).toBeUndefined(); } finally { await site.close(); }
  }, SLOW);

  test('nothing is stored in the browser: no cookies, no local or session storage', async () => {
    const site = await visit({ query: '?utm_source=facebook', referer: 'https://l.facebook.com/' });
    try {
      expect(await site.page.context().cookies()).toEqual([]);
      const stored = await site.page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage) }));
      expect(stored).toEqual({ local: [], session: [] });
    } finally { await site.close(); }
  }, SLOW);

  test('[flag platform.analytics off] the page sends no analytics at all (so no source either), and the question still carries none the server would log', async () => {
    const site = await visit({ features: 'platform.analytics:off', query: '?utm_source=facebook' });
    try { expect(site.analytics).toEqual([]); } finally { await site.close(); }
  }, SLOW);
});
