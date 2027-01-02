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

import { loadEesMap, eesQueryUrl, buildNamespace, EES_BASE, KS4_LA_COLUMNS, EES_EXTRA, getEesDecodedRows, resetEesLookupCache } from '../../ees-school.js';
import { getPerformanceData, getGIASDetails, getLAPerformanceKS2, getLAPerformanceKS4, getLAPerformanceKS5 } from '../../govuk.js';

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
  const URL_ = 'https://www.get-information-schools.service.gov.uk/Establishments/Establishment/Details/125427';

  // Probe the page itself first, with retries (GIAS is slow and occasionally 5xx). If this fails the
  // message says WHY (status, redirect target, challenge page), which getGIASDetails() cannot: it
  // swallows errors and just returns null.

  // Since 2027-01-02 GIAS's Azure WAF answers a 403 "JS challenge" to GitHub's runners (and this sandbox) while the Lambda in AWS eu-west-2 still gets the
  // real page (checked live: Caterham's A1 has admissions policy and religious character). The runner cannot verify this source, so a WAF challenge is
  // reported as INCONCLUSIVE with a visible warning, like Land Registry; the smoke tests after each deploy exercise GIAS from the real Lambda.
  const wafChallenge = (p) => {
    if (p?.status !== 403 || !/Azure WAF/i.test(p?.head ?? '')) return false;
    console.warn('[contract] INCONCLUSIVE: GIAS answered an Azure WAF challenge (403) to this IP. The detail page fetch and parse were NOT verified in this run.');
    return true;
  };

  async function probe(tries = 3) {
    let last;
    for (let i = 1; i <= tries; i++) {
      try {
        const res = await fetch(URL_, { headers: { 'User-Agent': UA }, redirect: 'manual', signal: AbortSignal.timeout(40_000) });
        const body = res.status === 200 || res.status === 403 ? await res.text() : '';
        if (res.status === 200 || (res.status >= 300 && res.status < 500)) {
          return { status: res.status, location: res.headers.get('location'), bytes: body.length, hasName: /Caterham/i.test(body), head: body.slice(0, 400).replace(/\s+/g, ' ') };
        }
        last = { status: res.status };
      } catch (e) { last = { error: String(e.message ?? e) }; }
      await new Promise(r => setTimeout(r, 3000 * i));
    }
    return last;
  }

  test('Caterham detail page is reachable (and is the real page, not a redirect or challenge)', async () => {
    const p = await probe();
    if (wafChallenge(p)) return;
    expect(p).toMatchObject({ status: 200, hasName: true });   // on failure, jest prints status/location/head
  }, 150_000);

  test('Caterham detail page parses into admissions policy and religious character', async () => {
    if (wafChallenge(await probe())) return;
    const d = await getGIASDetails('125427');
    expect(d).not.toBeNull();
    expect(d.admissionsPolicy).toBeTruthy();
    expect(d.religiousCharacter).toBeTruthy();
  }, 150_000);
});

// ── Local-authority comparison data sets ─────────────────────────────────────
// These feed the "Local Authority" columns. They broke silently on 2026-10-28 when DfE re-issued
// the KS4 data set (hardcoded ids vanished or changed meaning), blanking every LA column.
// Test LA: Surrey (E10000030).
describe('LA comparison data (feeds the "Local Authority" columns)', () => {
  const SURREY = 'E10000030';
  const EES_KS4_LA_DATASET = 'b3e19901-5d2b-b676-bb4c-e60937d74725';

  test('KS4 LA data set still has every column we map', async () => {
    const { body: meta } = await getJson(`${EES_BASE}/data-sets/${EES_KS4_LA_DATASET}/meta`);
    const cols = new Set(meta.indicators.map(i => i.column));
    expect(Object.values(KS4_LA_COLUMNS).filter(c => !cols.has(c))).toEqual([]);
  }, T);

  test('KS4 LA: Surrey returns plausible Attainment 8 and English & maths figures', async () => {
    const r = await getLAPerformanceKS4(SURREY);
    expect(r).not.toBeNull();
    expect(num(r.att8.yr25)).toBeGreaterThan(30);
    expect(num(r.att8.yr25)).toBeLessThan(70);
    expect(num(r.grade4Em.yr25)).toBeGreaterThan(40);
    expect(num(r.grade4Em.yr25)).toBeLessThan(95);
    expect(Object.keys(r).length).toBeGreaterThan(15);
  }, T);

  test('KS2 LA: Surrey returns a plausible reading/writing/maths expected-standard %', async () => {
    const r = await getLAPerformanceKS2(SURREY);
    expect(r).not.toBeNull();
    const latest = r.rwm.yr25 ?? r.rwm.yr24;
    expect(num(latest.expected)).toBeGreaterThan(40);
    expect(num(latest.expected)).toBeLessThan(90);
  }, T);

  test('KS5 LA: Surrey returns numeric average points and retention', async () => {
    const r = await getLAPerformanceKS5(SURREY);
    expect(r).not.toBeNull();
    expect(num(r.avgPoints)).toBeGreaterThan(20);
    expect(num(r.avgPoints)).toBeLessThan(60);
    expect(num(r.retention)).toBeGreaterThan(50);
  }, T);
});

// ── School census and leavers' destinations (TD-030) ─────────────────────────────────────────────────────────────
// Long-format data sets: our adapter finds each measure by NAME (indicator column, filter option label), so the
// failure to catch is a renamed or removed label, not a changed ID. Thresholds are generous.
describe('EES API: census and destinations data sets (TD-030)', () => {
  const live = (url) => getJson(url).then(r => r.body);

  test.each(Object.keys(EES_EXTRA))('%s data set is published', async (key) => {
    const { status, body } = await getJson(`${EES_BASE}/data-sets/${EES_EXTRA[key].dataSetId}`);
    expect(status).toBe(200);
    expect(body.status).toBe('Published');
    expect(body.latestVersion.geographicLevels).toContain('School');
  }, T);

  test('the labels our adapter looks up still exist in the metadata', async () => {
    const want = {
      CENSUS:    { cols: ['pupil_count', 'pupil_percent'], options: { Breakdown: ['Total', 'FSM eligible', 'First language other than English', 'Boarders'], Sex: ['Total', 'Female', 'Male'], Attendance: ['Total'] } },
      KS4_DEST:  { cols: ['pupil_percent', 'cohort_count'], options: { 'Destination measure': ['Sustained education, employment & apprenticeships', 'Sustained education destination', 'Further education', 'Sustained apprenticeships', 'Not recorded as a sustained destination'] } },
      DEST_1618: { cols: ['pupil_percent', 'cohort_count'], options: { 'Destination measure': ['Sustained education, employment & apprenticeships', 'UK higher education institution', 'Sustained apprenticeships', 'Sustained employment destination'] } },
    };
    for (const [key, w] of Object.entries(want)) {
      const meta = await live(`${EES_BASE}/data-sets/${EES_EXTRA[key].dataSetId}/meta`);
      const cols = new Set(meta.indicators.map(i => i.column));
      for (const c of w.cols) expect([key, c, cols.has(c)]).toEqual([key, c, true]);
      const opts = Object.fromEntries(meta.filters.map(f => [f.label, new Set(f.options.map(o => o.label))]));
      for (const [label, names] of Object.entries(w.options)) for (const n of names) expect([key, label, n, opts[label]?.has(n)]).toEqual([key, label, n, true]);
    }
  }, 120_000);

  test('Reigate School (state secondary): census gives a roll of 1,000+ with FSM and first-language %, and KS4 destinations a sustained %', async () => {
    resetEesLookupCache();
    const fetchJson = (url) => live(url);
    const census = EES_EXTRA.CENSUS.build(await getEesDecodedRows(EES_EXTRA.CENSUS.dataSetId, '145217', fetchJson));
    const c = toMap(census);
    expect(num(c.NOR)).toBeGreaterThan(1000);
    expect(num(c.PNUMFSM)).toBeGreaterThan(1);
    expect(num(c.PNUMEAL)).toBeGreaterThan(0);
    const dest = toMap(EES_EXTRA.KS4_DEST.build(await getEesDecodedRows(EES_EXTRA.KS4_DEST.dataSetId, '145217', fetchJson)));
    expect(num(dest.OVERALL_DESTPER)).toBeGreaterThan(50);
    expect(dest.DEST_LEAVERS_YEAR).toMatch(/^20\d\d$/);
  }, 120_000);

  test('Caterham (independent): the roll and 16-18 higher-education destination are published; KS4 destinations are not', async () => {
    resetEesLookupCache();
    const fetchJson = (url) => live(url);
    const c = toMap(EES_EXTRA.CENSUS.build(await getEesDecodedRows(EES_EXTRA.CENSUS.dataSetId, '125427', fetchJson)));
    expect(num(c.NOR)).toBeGreaterThan(500);
    const d = toMap(EES_EXTRA.DEST_1618.build(await getEesDecodedRows(EES_EXTRA.DEST_1618.dataSetId, '125427', fetchJson)));
    expect(num(d.TOT_HEPER)).toBeGreaterThan(30);
    expect(await getEesDecodedRows(EES_EXTRA.KS4_DEST.dataSetId, '125427', fetchJson)).toEqual([]);
  }, 120_000);

  test('through the real getPerformanceData: census and destinations arrive as namespaces next to the exam data', async () => {
    const perf = await getPerformanceData('145217');
    expect(Object.keys(perf)).toEqual(expect.arrayContaining(['L', 'KS4_25', 'CENSUS_25', 'KS4_PUPDEST_25']));
  }, 120_000);
});


describe('coverage: the DfE has not added or renamed anything we do not know about', () => {
  // The coverage ledger (docs/coverage/ees-ledger.json) only knows the indicators in sources/ees-school-map.json. If the DfE adds one, nothing on
  // our page would ever show it and nothing would say so. This fails daily until the map (and the ledger) are regenerated and the new column is decided.
  const map = loadEesMap();
  test.each(['KS2', 'KS4', 'KS5'])('%s: every indicator the data set publishes today is one the map knows', async (key) => {
    const spec = map[key];
    const res = await fetch(`${EES_BASE}/data-sets/${spec.dataSetId}/meta`);
    expect(res.status).toBe(200);
    const meta = await res.json();
    const known = new Set(Object.keys(spec.indicatorIds));
    const fresh = (meta.indicators ?? []).map(i => i.column).filter(c => !known.has(c));
    expect({ dataset: key, newIndicators: fresh }).toEqual({ dataset: key, newIndicators: [] });
  }, 60000);
});
