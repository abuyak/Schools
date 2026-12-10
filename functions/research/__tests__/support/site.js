/**
 * Serves the real front end (web/) from a throw-away local server and opens it in a real browser (Chromium via
 * Playwright), with the Lambda URL intercepted. Used by __tests__/browser/ — seam 8 in docs/architecture.html.
 *
 * The page is loaded under a NON-local hostname (schoolscanner.test → 127.0.0.1) so it takes the same code path
 * as production: analytics go by cross-origin fetch to the Lambda Function URL, not by sendBeacon to localhost.
 * Nothing leaves the machine: every request to the Lambda URL is answered by the test.
 */
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import playwright from 'playwright';
import { resolveFeatures, publicFeatures } from '../../features.js';

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
export const HOST = 'schoolscanner.test';

export function startStaticServer() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(WEB, rel === '/' ? 'index.html' : rel);
    if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    port: server.address().port,
    close: () => new Promise(r => server.close(r)),
  })));
}

export async function launch() {
  return playwright.chromium.launch({
    // CHROMIUM_PATH: use a specific binary (the cloud sandbox ships one). CI installs Playwright's own.
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: [`--host-resolver-rules=MAP ${HOST} 127.0.0.1`, '--no-sandbox'],
  });
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};

/**
 * Opens the site in a fresh page.
 * @param {object} o
 * @param {Browser} o.browser
 * @param {number}  o.port
 * @param {(payload:object)=>{status?:number, body?:object|string, abort?:boolean, delayMs?:number}} o.respond
 *        what the "Lambda" answers to each research POST
 * @param {{width:number,height:number}} [o.viewport]
 * @param {string} [o.features]       the FEATURES setting the "server" has (e.g. 'platform.paywall:on,branch.4:off'); default = nothing overridden
 * @param {'fail'|'slow'} [o.featuresMode]  'fail' = GET /api/features errors (the page must use its built-in defaults)
 * @param {string} [o.configJs]       replaces web/config.js for this page (backend address and environment)
 * @param {string} [o.query]          a query string to open the page with, e.g. '?utm_source=facebook'
 * @param {string} [o.referer]        the page the visitor came from (the Referer header)
 * @returns {Promise<{page, requests:object[], analytics:object[], pageErrors:string[], close:()=>Promise<void>}>}
 */
export async function openSite({ browser, port, respond, viewport = { width: 1280, height: 900 }, features = '', featuresMode, configJs, query = '', referer }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const requests = [];     // research payloads the page sent
  const analytics = [];    // analytics events the page sent
  const featureRequests = [];   // GET /api/features calls
  const pageErrors = [];   // uncaught JS errors in the page
  const apiUrls = [];      // every URL the page called on the Lambda host (to check WHICH backend it uses)
  page.on('pageerror', e => pageErrors.push(String(e)));

  await page.route(/lambda-url\.eu-west-2\.on\.aws/, async (route) => {
    const req = route.request();
    apiUrls.push(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (req.method() === 'GET' && /\/api\/features$/.test(new URL(req.url()).pathname)) {
      featureRequests.push(req.url());
      if (featuresMode === 'fail') return route.abort('failed');
      return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify({ httpStatus: 200, features: publicFeatures(resolveFeatures({ setting: features }).flags) }) });
    }
    const isAnalytics = /\/api\/analytics\/click$/.test(new URL(req.url()).pathname);
    const payload = JSON.parse(req.postData() ?? '{}');
    if (isAnalytics) { analytics.push(payload); return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: '{}' }); }
    requests.push(payload);
    const out = respond(payload);
    if (out.delayMs) await new Promise(r => setTimeout(r, out.delayMs));
    if (out.abort) return route.abort('failed');
    return route.fulfill({
      status: out.status ?? 200, headers: CORS, contentType: 'application/json',
      body: typeof out.body === 'string' ? out.body : JSON.stringify(out.body),
    });
  });

  // configJs: what config.js says for this page (the test site's deploy writes its own); default = the committed file
  if (configJs) await page.route(/\/config\.js$/, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: configJs }));
  await page.goto(`http://${HOST}:${port}/${query}`, referer ? { referer } : undefined);
  return { page, requests, analytics, apiUrls, featureRequests, pageErrors, close: () => context.close() };
}

/** Types a question into the open page and submits it. */
/** Chooses the branch tab, fills the branch's fields ({ 'f-a': 'Reigate Grammar School' } etc.; Branch 4 uses 'question') and submits. */
export async function ask(page, { branch, fields }) {
  await page.click(`[data-branch="${branch}"]`);
  for (const [id, value] of Object.entries(fields)) await page.fill(`#${id}`, value);
  await page.click('#submit-button');
}
