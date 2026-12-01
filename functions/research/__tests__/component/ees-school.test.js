/**
 * ees-school.test.js — OFFLINE tests for the EES school-level data adapter.
 *
 * These use recorded API responses (__tests__/fixtures/ees/*.json) and the legacy
 * CSV fixtures captured on 2026-10-09 (__tests__/fixtures/{urn}.json), so they need
 * no network. The live checks are in __tests__/contract/ees.contract.test.js.
 *
 * The key idea: the NEW API must reproduce the OLD CSV's numbers. If a mapping in
 * sources/ees-school-map.json is wrong, the parity test below fails.
 */

import { readFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import {
  loadEesMap, buildNamespace, deriveLNamespace, phaseFlags, datasetsFor,
  getEesSchoolPerformance, eesQueryUrl,
} from '../../ees-school.js';
import { getGiasSchool } from '../../local-data.js';
import { KS4_LA_COLUMNS, getEesLookup, resetEesLookupCache } from '../../ees-school.js';
import { getLAPerformanceKS4 } from '../../govuk.js';

const __dir = dirname(fileURLToPath(import.meta.url));
const readJson = (p) => JSON.parse(readFileSync(join(__dir, '..', p), 'utf8'));
const legacy = (urn) => readJson(`fixtures/${urn}.json`);
const recorded = (key, urn) => readJson(`fixtures/ees/${key}-${urn}.json`);

const ALL_URNS = ['124987', '125068', '125357', '125427', '137648', '145005', '145217', '102055', '100065'];
const num = (x) => { const n = Number(String(x).replace('%', '')); return Number.isNaN(n) ? null : n; };
const toMap = (rows) => Object.fromEntries(rows.map(r => [r.variable, r.value]));

describe('map integrity (sources/ees-school-map.json)', () => {
  const map = loadEesMap();

  test.each(Object.keys(map))('%s: has a data set, current period and mapped variables', (key) => {
    const spec = map[key];
    expect(spec.dataSetId).toMatch(/^[0-9a-f-]{36}$/);
    expect(spec.periods).toContain(spec.period);
    expect(Object.keys(spec.vars).length).toBeGreaterThan(20);
    expect(spec.namespace).toMatch(/^KS[245]_25$/);
  });

  test.each(Object.keys(map))('%s: every mapped variable points at a known indicator', (key) => {
    const spec = map[key];
    for (const [variable, v] of Object.entries(spec.vars)) {
      expect({ variable, known: v.c in spec.indicatorIds }).toEqual({ variable, known: true });
    }
  });

  test('previous-year variables resolve to an earlier period that exists', () => {
    const spec = map.KS4;
    const prev = Object.entries(spec.vars).filter(([, v]) => v.p === -1);
    expect(prev.length).toBeGreaterThan(0);
    expect(spec.periods.indexOf(spec.period) - 1).toBeGreaterThanOrEqual(0);
  });
});

describe('L namespace is rebuilt locally and matches the old CSV', () => {
  test.each(ALL_URNS)('%s', (urn) => {
    const fx = legacy(urn);
    const oldL = toMap(fx.performance.L);
    const derived = toMap(deriveLNamespace(getGiasSchool(urn), fx.giasDetails?.religiousCharacter ?? null));
    for (const [variable, value] of Object.entries(derived)) {
      expect({ variable, value }).toEqual({ variable, value: oldL[variable] });
    }
    // everything the renderers read must be present
    for (const v of ['AGELOW', 'AGEHIGH', 'GENDER', 'ADMPOL', 'ISPRIMARY', 'ISSECONDARY', 'ISPOST16']) {
      expect(derived[v]).toBeDefined();
    }
  });

  test('phase flags rule', () => {
    expect(phaseFlags(3, 11)).toEqual({ primary: true, secondary: false, post16: false });
    expect(phaseFlags(11, 16)).toEqual({ primary: false, secondary: true, post16: false });
    expect(phaseFlags(10, 19)).toEqual({ primary: true, secondary: true, post16: true });
    expect(phaseFlags(16, 19)).toEqual({ primary: false, secondary: false, post16: true }); // sixth-form school
    expect(phaseFlags('x', 19)).toBeNull();
  });
});

describe('parity: new API values reproduce the old CSV values', () => {
  const map = loadEesMap();
  const cases = [
    ['KS4', ['125427', '100065', '145217', '102055']],
    ['KS5', ['125427', '100065', '102055', '145005']],
    ['KS2', ['125068', '137648']],
  ].flatMap(([key, urns]) => urns.map(urn => [key, urn]));

  test.each(cases)('%s %s', (key, urn) => {
    const spec = map[key];
    const built = toMap(buildNamespace(spec, recorded(key, urn).results));
    const old = toMap(legacy(urn).performance[spec.namespace] ?? []);

    const mapped = Object.keys(built);
    expect(mapped.length).toBeGreaterThan(5);

    // EXACT text match (not just numeric): downstream code compares strings such as "0.0%".
    const wrong = mapped.filter(v => v in old && built[v] !== old[v]).map(v => `${v}: new ${built[v]} vs old ${old[v]}`);
    expect(wrong).toEqual([]);
  });

  test('percentages keep their % sign and old decimals (regression: 75.0% was rendering as 75)', () => {
    const b = toMap(buildNamespace(map.KS4, recorded('KS4', '125427').results));
    expect(b.PBPUP).toBe('55.3%');
    expect(b.PTEBACLAN_E_PTQ_EE).toBe('75.0%');
    expect(b.ATT8SCR).toBe('17.6');
  });

  test('Caterham headline figures (Attainment 8, pupils) are present and plausible', () => {
    const built = toMap(buildNamespace(map.KS4, recorded('KS4', '125427').results));
    expect(num(built.ATT8SCR)).toBeGreaterThan(0);
    expect(num(built.ATT8SCR)).toBeLessThan(90);
    expect(num(built.TPUP)).toBeGreaterThan(50);
    expect(built.ATT8SCR_GIRLS).toBeDefined();
    expect(built.ATT8SCR_BOYS).toBeDefined();
  });
});

describe('buildNamespace edge cases', () => {
  const spec = {
    period: '2024/2025', periods: ['2023/2024', '2024/2025'],
    indicatorIds: { att8: 'i1', pupils: 'i2' },
    filterOptions: { o1: ['Sex', 'Total'], o2: ['Sex', 'Girls'] },
    vars: {
      ATT8: { c: 'att8', d: 'A8' },
      ATT8_GIRLS: { c: 'att8', f: { Sex: 'Girls' }, dp: 1, d: 'A8 girls' },   // dp: old text format kept (44 -> "44.0")
      ATT8_PREV: { c: 'att8', p: -1, d: 'A8 prev' },
      TPUP: { c: 'pupils', d: 'pupils' },
    },
  };
  const row = (period, opt, values) => ({ timePeriod: { period }, filters: { f1: opt }, values });

  test('picks the right row for filters and previous year', () => {
    const out = toMap(buildNamespace(spec, [
      row('2024/2025', 'o1', { i1: '40.5', i2: '120' }),
      row('2024/2025', 'o2', { i1: '44.0' }),
      row('2023/2024', 'o1', { i1: '39.0' }),
    ]));
    expect(out).toEqual({ ATT8: '40.5', ATT8_GIRLS: '44.0', ATT8_PREV: '39', TPUP: '120' }); // shortest form unless the old text had fixed decimals
  });

  test('percent and decimal formats follow the old CSV text', () => {
    const pctSpec = { ...spec, vars: {
      PCT1: { c: 'att8', u: '%', dp: 1, d: '' }, PCT0: { c: 'att8', u: '%', dp: 0, d: '' },
      ZERO: { c: 'pupils', u: '%', dp: 1, d: '' }, SHORT: { c: 'att8', d: '' } } };
    const out = toMap(buildNamespace(pctSpec, [row('2024/2025', 'o1', { i1: '75', i2: '0' })]));
    expect(out).toEqual({ PCT1: '75.0%', PCT0: '75%', ZERO: '0.0%', SHORT: '75' });
  });

  test.each(['z', 'c', 'x', 'u', 'LOW', 'NE', 'SUPP', ''])('suppressed value %p is dropped', (code) => {
    const out = toMap(buildNamespace(spec, [row('2024/2025', 'o1', { i1: code, i2: '120' })]));
    expect(out.ATT8).toBeUndefined();
    expect(out.TPUP).toBe('120');
  });

  test('no rows → no variables', () => {
    expect(buildNamespace(spec, [])).toEqual([]);
  });
});

describe('getEesSchoolPerformance', () => {
  const ok = (key, urn) => async (url) => (url.includes(loadEesMap()[key].dataSetId) ? recorded(key, urn) : { results: [] });

  test('Caterham (10–19) queries KS2, KS4 and KS5 performance; builds KS4/KS5 plus L (census and destinations tested in ees-extra.test.js)', async () => {
    const calls = [];
    const fetchJson = async (url) => {
      calls.push(url);
      const key = Object.keys(loadEesMap()).find(k => url.includes(loadEesMap()[k].dataSetId));
      if (!key) return null;                                   // census / destinations: not under test here
      return key === 'KS2' ? { results: [] } : recorded(key, '125427');
    };
    const { namespaces, status } = await getEesSchoolPerformance('125427', { fetchJson, religiousCharacter: 'Christian' });
    const perf = calls.filter(u => Object.values(loadEesMap()).some(m => u.includes(m.dataSetId)));
    expect(perf).toHaveLength(3);
    expect(perf.every(u => u.includes('locations.in=SCH%7Curn%7C125427'))).toBe(true);
    expect({ KS2: status.KS2, KS4: status.KS4, KS5: status.KS5 }).toEqual({ KS2: 'no_rows', KS4: 'ok', KS5: 'ok' });
    expect(Object.keys(namespaces).sort()).toEqual(['KS4_25', 'KS5_25', 'L']);
    expect(toMap(namespaces.L).RELCHAR).toBe('Christian');
  });

  test('a failed request is reported as fail, not silently dropped', async () => {
    const { namespaces, status } = await getEesSchoolPerformance('125427', { fetchJson: async () => null });
    expect(status).toEqual({ KS2: 'fail', KS4: 'fail', KS5: 'fail', CENSUS: 'fail', KS4_DEST: 'fail', DEST_1618: 'fail' });
    expect(Object.keys(namespaces)).toEqual(['L']); // identity still available locally
  });

  test('only phase-relevant data sets are queried', () => {
    expect(datasetsFor(getGiasSchool('137648'))).toEqual(['KS2']);            // primary 3–11
    expect(datasetsFor(getGiasSchool('145217'))).toEqual(['KS4']);            // secondary 11–16
    expect(datasetsFor(getGiasSchool('125427'))).toEqual(['KS2', 'KS4', 'KS5']); // all-through 10–19
    expect(datasetsFor(null)).toEqual(['KS2', 'KS4', 'KS5']);                  // unknown school
    expect(datasetsFor(getGiasSchool('145005'))).toEqual(['KS5']);            // sixth form 16–19
  });

  test('query URL targets the school-level geography by URN', () => {
    const url = eesQueryUrl('abc', '125427');
    expect(url).toContain('/data-sets/abc/query');
    expect(url).toContain('geographicLevels.eq=SCH');
    expect(url).toContain('SCH%7Curn%7C125427');
  });
});

describe('recorded fixtures exist', () => {
  test.each([['KS4', '125427'], ['KS5', '125427'], ['KS2', '137648']])('%s-%s', (key, urn) => {
    expect(existsSync(join(__dir, '..', `fixtures/ees/${key}-${urn}.json`))).toBe(true);
  });
});

// ── KS4 local-authority comparison ───────────────────────────────────────────
// Regression: DfE re-issued the KS4 LA data set (2026-10-28); the hardcoded indicator/filter IDs
// vanished (some were reused for other measures) and the whole "Local Authority" column showed "—".
// IDs are now resolved by column name from the data set's metadata.
describe('getLAPerformanceKS4 (resolves IDs by column name)', () => {
  const rec = recorded('KS4-LA', 'E10000030'); // Surrey, real API responses (scripts/record-ees-responses.mjs)
  const realFetch = global.fetch;
  let urls;

  /** Replay the recorded API. `renameIds` simulates a re-issued data set where every indicator id changed. */
  const replay = ({ renameIds = false, failMeta = false } = {}) => {
    const rn = (id) => (renameIds ? `N${id}` : id);
    urls = [];
    global.fetch = async (url) => {
      url = String(url); urls.push(url);
      const json = (b) => ({ ok: true, status: 200, json: async () => b, text: async () => JSON.stringify(b) });
      if (url.endsWith('/meta')) {
        if (failMeta) return { ok: false, status: 503, json: async () => ({}), text: async () => '' };
        return json({ ...rec.meta, indicators: rec.meta.indicators.map(i => ({ ...i, id: rn(i.id) })) });
      }
      const year = new URL(url).searchParams.get('timePeriods.in');
      const q = rec.queries[year];
      if (!q) return json({ results: [] });
      return json({ ...q, results: q.results.map(r => ({ ...r, values: Object.fromEntries(Object.entries(r.values).map(([k, v]) => [rn(k), v])) })) });
    };
  };
  beforeEach(() => resetEesLookupCache());
  afterAll(() => { global.fetch = realFetch; });

  test('returns values that match the 2026-10-09 capture for Surrey', async () => {
    replay();
    const r = await getLAPerformanceKS4('E10000030');
    expect(r.att8.yr25).toBe('50.8');
    expect(r.att8Eng.yr25).toBe('10.6');
    expect(r.att8Mat.yr25).toBe('10.2');
    expect(r.grade4Em.yr25).toBe('73.5');
    expect(r.eng94.yr25).toBe('80.5');
    expect(r.lan94.yr25).toBe('76.8');
    expect(r.lan95.yr25).toBe('64.2');
    expect(r.lan1.yr25).toBe('98.2');
  });

  test('keeps working when DfE re-issues the data set with different indicator ids', async () => {
    replay({ renameIds: true });
    const r = await getLAPerformanceKS4('E10000030');
    expect(r.att8.yr25).toBe('50.8');
  });

  test('selects the all-pupils row by passing the Total option of every filter group', async () => {
    replay();
    await getLAPerformanceKS4('E10000030');
    const q = new URL(urls.find(u => u.includes('/query?'))).searchParams;
    const totals = rec.meta.filters.flatMap(f => f.options.filter(o => o.label === 'Total').map(o => o.id));
    expect(totals.length).toBeGreaterThan(5);
    expect(q.getAll('filters.in').sort()).toEqual([...totals].sort());
  });

  test('measures we cannot reproduce are absent, not guessed', async () => {
    replay();
    const r = await getLAPerformanceKS4('E10000030');
    for (const k of ['ebaccEntry', 'ebEeng', 'ebEmat', 'ebEsci', 'ebEhum', 'ebElan', 'destOver', 'destEdu', 'hum94']) {
      expect(r[k]).toBeUndefined();
    }
  });

  test('metadata failure returns null and logs govuk_ks4_la_fail (always-logged)', async () => {
    replay({ failMeta: true });
    const realLog = console.log; const lines = [];
    console.log = (...a) => { lines.push(a.map(String).join(' ')); };
    let r;
    try { r = await getLAPerformanceKS4('E10000030'); } finally { console.log = realLog; }
    const logged = lines.join('\n');
    expect(r).toBeNull();
    expect(logged).toContain('govuk_ks4_la_fail');
  });

  test('every mapped column exists in the recorded metadata', () => {
    const cols = new Set(rec.meta.indicators.map(i => i.column));
    expect(Object.values(KS4_LA_COLUMNS).filter(c => !cols.has(c))).toEqual([]);
  });
});
