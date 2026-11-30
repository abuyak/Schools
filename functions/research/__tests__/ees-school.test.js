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
} from '../ees-school.js';
import { getGiasSchool } from '../local-data.js';

const __dir = dirname(fileURLToPath(import.meta.url));
const readJson = (p) => JSON.parse(readFileSync(join(__dir, p), 'utf8'));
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

    const wrong = mapped.filter(v => {
      if (!(v in old)) return false;
      const a = num(built[v]), b = num(old[v]);
      return a !== null && b !== null && Math.abs(a - b) > 1e-6;
    });
    expect(wrong).toEqual([]);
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
      ATT8_GIRLS: { c: 'att8', f: { Sex: 'Girls' }, d: 'A8 girls' },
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
    expect(out).toEqual({ ATT8: '40.5', ATT8_GIRLS: '44.0', ATT8_PREV: '39.0', TPUP: '120' });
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

  test('Caterham (10–19) queries KS2, KS4 and KS5; builds KS4/KS5 plus L', async () => {
    const calls = [];
    const fetchJson = async (url) => {
      calls.push(url);
      const key = Object.keys(loadEesMap()).find(k => url.includes(loadEesMap()[k].dataSetId));
      return key === 'KS2' ? { results: [] } : recorded(key, '125427');
    };
    const { namespaces, status } = await getEesSchoolPerformance('125427', { fetchJson, religiousCharacter: 'Christian' });
    expect(calls).toHaveLength(3);
    expect(calls.every(u => u.includes('locations.in=SCH%7Curn%7C125427'))).toBe(true);
    expect(status).toEqual({ KS2: 'no_rows', KS4: 'ok', KS5: 'ok' });
    expect(Object.keys(namespaces).sort()).toEqual(['KS4_25', 'KS5_25', 'L']);
    expect(toMap(namespaces.L).RELCHAR).toBe('Christian');
  });

  test('a failed request is reported as fail, not silently dropped', async () => {
    const { namespaces, status } = await getEesSchoolPerformance('125427', { fetchJson: async () => null });
    expect(status).toEqual({ KS2: 'fail', KS4: 'fail', KS5: 'fail' });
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
    expect(existsSync(join(__dir, `fixtures/ees/${key}-${urn}.json`))).toBe(true);
  });
});
