/**
 * LIVE CONTRACT TESTS — upstream government endpoints.
 *
 * These call the real DfE / GIAS services. They answer one question:
 *   "Are the endpoints we depend on still available, and do they still return
 *    data for a known test school?"
 *
 * They exist because on 2026-10/11 DfE retired the compare-school-performance CSV
 * endpoint (it started 301-redirecting to a search page). Nothing failed loudly:
 * every unit test passed (fixtures were captured earlier) and Part A silently showed
 * "Not retrieved" for every school. A contract test would have caught it.
 *
 * Run:   npm run test:contract
 * CI:    daily + on every push/PR (.github/workflows/deploy.yml, job `contract`).
 *        It runs from a GitHub runner — a datacenter IP, like the Lambda — so it also
 *        catches sites that start blocking or challenging cloud traffic.
 * Excluded from plain `npm test` (see package.json) so offline runs stay offline.
 *
 * TEST SCHOOLS (stable, well-known URNs; thresholds are deliberately generous so that
 * normal yearly data changes don't fail the build, but a dead endpoint does):
 *   125427  Caterham School      independent, 10–19  → KS4 + KS5
 *   145217  Reigate School       state secondary     → KS4
 *   137648  Redriff Primary      state primary       → KS2
 *   145005  state sixth form     16–19               → KS5
 *
 * Sandbox note: Node's built-in fetch ignores HTTPS_PROXY. If you run this behind a
 * proxy, use NODE_USE_ENV_PROXY=1 (Node >= 22.21).
 */

import { loadEesMap, eesQueryUrl, buildNamespace, EES_BASE } from '../../ees-school.js';
import { getPerformanceData, getGIASDetails } from '../../govuk.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const T = 60_000;

async function getJson(url, tries = 3) {
  let last;
  for (let i = 1; i <= tries; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'manual', signal: AbortSignal.timeout(30_000) });
      // A redirect is a CONTRACT FAILURE: it is exactly how the retired CSV host failed.
      if (res.status >= 300 && res.status < 400) throw new Error(`REDIRECTED ${res.status} → ${res.headers.get('location')} (${url})`);
      if (res.status < 500) return { status: res.status, body: res.status === 200 ? await res.json() : null };
      last = new Error(`HTTP ${res.status} ${url}`);
    } catch (e) {
      if (String(e.message).startsWith('REDIRECTED')) throw e;
      last = e;
    }
    await new Promise(r => setTimeout(r, 2000 * i));
  }
  throw last;
}

const toMap = (rows) => Object.fromEntries(rows.map(r => [r.variable, r.value]));
const num = (x) => Number(String(x).replace('%', ''));

describe('EES API: the data sets we depend on still exist and have not changed shape', () => {
  const map = loadEesMap();

  test.each(Object.keys(map))('%s data set is published and returns metadata', async (key) => {
    const spec = map[key];
    const { status, body } = await getJson(`${EES_BASE}/data-sets/${spec.dataSetId}`);
    expect(status).toBe(200);
    expect(body.status).toBe('Published');
  }, T);

  test.each(Object.keys(map))('%s: every indicator we map still exists with the same id, and our period is published', async (key) => {
    const spec = map[key];
    const { body: meta } = await getJson(`${EES_BASE}/data-sets/${spec.dataSetId}/meta`);
    const liveIds = new Set(meta.indicators.map(i => i.id));
    const missing = Object.entries(spec.indicatorIds)
      .filter(([col, id]) => Object.values(spec.vars).some(v => v.c === col) && !liveIds.has(id))
      .map(([col]) => col);
    expect(missing).toEqual([]);
    expect(meta.timePeriods.map(t => t.period)).toContain(spec.period);
  }, T);
});

describe('EES API: returns data for the test schools', () => {
  const map = loadEesMap();
  // [data set, URN, minimum variables we expect to build]
  const cases = [
    ['KS4', '125427', 35],
    ['KS5', '125427', 8],
    ['KS4', '145217', 60],
    ['KS2', '137648', 12],
    ['KS5', '145005', 50],
  ];

  test.each(cases)('%s / %s returns rows and builds ≥ %i variables', async (key, urn, min) => {
    const spec = map[key];
    const { status, body } = await getJson(eesQueryUrl(spec.dataSetId, urn));
    expect(status).toBe(200);
    expect(body.results.length).toBeGreaterThan(0);
    expect(body.results.some(r => r.timePeriod.period === spec.period)).toBe(true);

    const built = buildNamespace(spec, body.results);
    expect(built.length).toBeGreaterThanOrEqual(min);
  }, T);

  test('Caterham headline figures are numeric and plausible', async () => {
    const spec = map.KS4;
    const { body } = await getJson(eesQueryUrl(spec.dataSetId, '125427'));
    const v = toMap(buildNamespace(spec, body.results));
    expect(num(v.ATT8SCR)).toBeGreaterThan(0);
    expect(num(v.ATT8SCR)).toBeLessThan(90);
    expect(num(v.TPUP)).toBeGreaterThan(50);
  }, T);
});

describe('End to end through govuk.js: getPerformanceData() returns usable data', () => {
  test('Caterham: identity + KS4 + KS5, with a real Attainment 8 score', async () => {
    const perf = await getPerformanceData('125427');
    expect(perf).not.toBeNull();
    expect(Object.keys(perf)).toEqual(expect.arrayContaining(['L', 'KS4_25', 'KS5_25']));
    expect(num(toMap(perf.KS4_25).ATT8SCR)).toBeGreaterThan(0);
    expect(toMap(perf.L).AGEHIGH).toBe('19');
  }, T);

  test('state secondary, state primary and sixth form each return their own key stage', async () => {
    expect(Object.keys(await getPerformanceData('145217'))).toContain('KS4_25');
    expect(Object.keys(await getPerformanceData('137648'))).toContain('KS2_25');
    expect(Object.keys(await getPerformanceData('145005'))).toContain('KS5_25');
  }, T);
});

describe('GIAS school detail page (feeds A1: admissions policy, religious character)', () => {
  test('Caterham detail page is reachable and parses', async () => {
    const d = await getGIASDetails('125427');
    expect(d).not.toBeNull();
    expect(d.admissionsPolicy).toBeTruthy();
    expect(d.religiousCharacter).toBeTruthy();
  }, T);
});
