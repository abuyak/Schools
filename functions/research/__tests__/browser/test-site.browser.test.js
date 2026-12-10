/**
 * BROWSER: the real page as a TEST COPY (web/config.js replaced the way deploy-test.yml does it). A test copy must (1) say so on every page and
 * (2) talk only to its own backend, never the real one. The real site (the committed config.js) shows no banner and uses the real backend.
 */
import { runScenario } from '../support/run-scenario.js';
import { startStaticServer, launch, openSite, ask } from '../support/site.js';

const SLOW = 120_000;
const PROD_API = 'ep6az35owvnis2c6n6wcl7axyy0elrlh.lambda-url.eu-west-2.on.aws';
const TEST_API = 'testtesttesttesttesttesttest1234.lambda-url.eu-west-2.on.aws';
let server, browser, body;

beforeAll(async () => {
  body = (await runScenario('b1-redriff-primary')).body;
  server = await startStaticServer();
  browser = await launch();
}, SLOW);
afterAll(async () => { await browser?.close(); await server?.close(); });

async function run(configJs) {
  const site = await openSite({ browser, port: server.port, configJs, respond: () => ({ status: 200, body }) });
  await ask(site.page, { branch: 'prompt_branch_1', fields: { 'f-a': 'Redriff Primary School' } });
  await site.page.waitForSelector('#result-card:not([hidden])');
  return site;
}
const hosts = (urls) => [...new Set(urls.map(u => new URL(u).host))];

describe('the real site (committed config.js)', () => {
  test('no test banner, and every backend call goes to the real backend', async () => {
    const site = await run();
    try {
      expect(await site.page.$('.env-banner')).toBeNull();
      expect(hosts(site.apiUrls)).toEqual([PROD_API]);
      expect(site.pageErrors).toEqual([]);
    } finally { await site.close(); }
  }, SLOW);
});

describe('a test copy (config.js with env: "test" and its own backend)', () => {
  const config = `window.SS_CONFIG = { api: "https://${TEST_API}/", env: "test" };`;

  test('shows the TEST SITE banner, at the top, on every page it draws', async () => {
    const site = await run(config);
    try {
      const banner = site.page.locator('.env-banner');
      expect(await banner.count()).toBe(1);
      expect(await banner.innerText()).toMatch(/^TEST SITE: not the real School Scanner/);
      expect(await banner.getAttribute('role')).toBe('status');
      expect(await site.page.evaluate(() => document.body.firstElementChild.className)).toBe('env-banner');
    } finally { await site.close(); }
  }, SLOW);

  test('every call (features, the question, analytics) goes to the test backend; none reaches the real one', async () => {
    const site = await run(config);
    try {
      expect(site.apiUrls.length).toBeGreaterThan(2);
      expect(hosts(site.apiUrls)).toEqual([TEST_API]);
      expect(site.apiUrls.some(u => u.includes(PROD_API))).toBe(false);
      expect(site.apiUrls.some(u => /\/api\/features$/.test(u))).toBe(true);
      expect(site.apiUrls.some(u => /\/api\/analytics\/click$/.test(u))).toBe(true);
      expect(site.requests).toHaveLength(1);                         // the question reached the (test) backend
      expect(site.apiUrls.every(u => !u.includes('//' + TEST_API + '//'))).toBe(true);   // a trailing slash in config.js does not double up
    } finally { await site.close(); }
  }, SLOW);

  test('env: "prod" written explicitly behaves as the real site (no banner)', async () => {
    const site = await run(`window.SS_CONFIG = { api: "https://${PROD_API}", env: "prod" };`);
    try { expect(await site.page.$('.env-banner')).toBeNull(); } finally { await site.close(); }
  }, SLOW);
});
