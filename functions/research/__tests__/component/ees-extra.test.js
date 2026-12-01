/**
 * School census and leavers' destinations from the EES API (TECH_DEBT TD-030).
 *
 * Offline: replays real API responses recorded by scripts/record-ees-responses.mjs and decodes them exactly as
 * production does (indicator and filter IDs resolved by NAME from the metadata, never hard-coded).
 *
 * Ground truth: the 2026-10-09 captures of the retired DfE CSV. The old destination values equal the API's
 * 2022/23 rows (the API also holds a newer 2023/24 year the old data did not), so parity is checked on that row.
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import {
  decodeEesRows, buildCensusNamespace, buildKs4DestinationsNamespace, buildDestinations1618Namespace,
  getEesSchoolPerformance, extraDatasetsFor, EES_EXTRA, resetEesLookupCache,
} from '../../ees-school.js';
import { getGiasSchool } from '../../local-data.js';

const FX = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const json = (f) => JSON.parse(readFileSync(join(FX, f), 'utf8'));
const legacy = (urn) => json(`${urn}.json`).performance;

function decoderFor(key) {
  const meta = json(`ees/EXTRA-${key}-meta.json`);
  return {
    column: Object.fromEntries(meta.indicators.map(i => [i.id, i.column])),
    option: Object.fromEntries(meta.filters.flatMap(f => f.options.map(o => [o.id, [f.label, o.label]]))),
  };
}
const rowsFor = (key, urn) => decodeEesRows(json(`ees/EXTRA-${key}-${urn}.json`).results, decoderFor(key));
const toMap = (ns) => Object.fromEntries((ns ?? []).map(r => [r.variable, r.value]));
const oldVal = (ns, variable) => parseInt(String(legacy(ns.urn)[ns.name].find(r => r.variable === variable)?.value), 10);

beforeEach(() => resetEesLookupCache());

describe('census (pupils on roll, free school meals, first language, boarders)', () => {
  test('state secondary (Reigate School): totals, sex split, FSM and first-language percentages', () => {
    const c = toMap(buildCensusNamespace(rowsFor('CENSUS', '145217')));
    expect(c).toMatchObject({ NOR: '1252', NORG: '589', NORB: '663', NUMFSM: '254', PNUMFSM: '20.3%', PNUMEAL: '7.5%' });
    expect(Number(c.NORG) + Number(c.NORB)).toBe(Number(c.NOR));
  });

  test('state primary (Redriff): pupil numbers present', () => {
    const c = toMap(buildCensusNamespace(rowsFor('CENSUS', '137648')));
    expect(Number(c.NOR)).toBeGreaterThan(300);
    expect(Number(c.NORG) + Number(c.NORB)).toBe(Number(c.NOR));
  });

  test('independent (Caterham): the roll, sex split and boarders survive; FSM and first language are suppressed, not zero', () => {
    const c = toMap(buildCensusNamespace(rowsFor('CENSUS', '125427')));
    expect(c).toMatchObject({ NOR: '1029', NORG: '495', NORB: '534', NUMBOARD: '169' });
    expect(c).not.toHaveProperty('PNUMFSM');
    expect(c).not.toHaveProperty('PNUMEAL');
  });

  test('independent (UCS): same shape', () => {
    const c = toMap(buildCensusNamespace(rowsFor('CENSUS', '100065')));
    expect(Number(c.NOR)).toBeGreaterThan(500);
    expect(c).not.toHaveProperty('PNUMFSM');
  });

  test('the same census count is not mistaken between sexes or attendance patterns (NOR is the all-sex, all-attendance row)', () => {
    const rows = rowsFor('CENSUS', '145217');
    const totals = rows.filter(r => r.f.Breakdown === 'Total').map(r => `${r.f.Sex}/${r.f.Attendance}=${r.v.pupil_count}`);
    expect(totals).toContain('Total/Total=1252');
    expect(toMap(buildCensusNamespace(rows)).NOR).toBe('1252');
  });
});

describe("key stage 4 leavers' destinations (state schools)", () => {
  test('Reigate School: the newest year, labelled as the 2024 leavers', () => {
    const d = toMap(buildKs4DestinationsNamespace(rowsFor('KS4_DEST', '145217')));
    expect(d).toMatchObject({ OVERALL_DESTPER: '92.7%', EDUCATIONPER: '89.9%', FEPER: '21.9%', APPRENPER: '0.8%', NOT_SUSTAINEDPER: '4.5%', DEST_LEAVERS_YEAR: '2024' });
    expect(Number(d.DEST_COHORT)).toBeGreaterThan(100);
  });

  test('independent schools have no rows in this data set', () => {
    expect(rowsFor('KS4_DEST', '125427')).toEqual([]);
    expect(buildKs4DestinationsNamespace([])).toEqual([]);
  });

  test.each([
    ['145217', ['OVERALL_DESTPER', 'EDUCATIONPER', 'FEPER', 'APPRENPER', 'NOT_SUSTAINEDPER']],
    ['102055', ['OVERALL_DESTPER', 'EDUCATIONPER', 'FEPER', 'APPRENPER', 'NOT_SUSTAINEDPER']],
  ])('PARITY with the retired DfE CSV: the API 2022/23 row equals the old value, %s', (urn, vars) => {
    const prior = rowsFor('KS4_DEST', urn).filter(r => r.period === '2022/2023');
    const api = toMap(buildKs4DestinationsNamespace(prior));
    for (const v of vars) expect(Math.round(parseFloat(api[v]))).toBe(oldVal({ urn, name: 'KS4_PUPDEST_25' }, v));
  });
});

describe("16-18 study leavers' destinations (state and independent)", () => {
  test('Caterham (independent): 85.8% to UK higher education, 2024 leavers, a cohort of 162', () => {
    const d = toMap(buildDestinations1618Namespace(rowsFor('DEST_1618', '125427')));
    expect(d).toMatchObject({ TOT_HEPER: '85.8%', DEST_SUSTAINEDPER: '89.5%', TOT_APPRENPER: '0.6%', TOT_EMPLOYMENTPER: '1.9%', DEST_LEAVERS_YEAR: '2024', DEST_COHORT: '162' });
  });

  test('UCS (independent) has data too', () => {
    expect(toMap(buildDestinations1618Namespace(rowsFor('DEST_1618', '100065'))).TOT_HEPER).toMatch(/%$/);
  });

  test.each([['102055'], ['145005']])('PARITY with the retired DfE CSV: the API 2022/23 row equals the old value, %s', (urn) => {
    const prior = rowsFor('DEST_1618', urn).filter(r => r.period === '2022/2023');
    const api = toMap(buildDestinations1618Namespace(prior));
    // the old CSV rounded to whole numbers, and not always the same way as the API's one-decimal figure (12.6 → "12%")
    for (const v of ['TOT_HEPER', 'TOT_APPRENPER', 'TOT_EMPLOYMENTPER']) expect(Math.abs(Math.round(parseFloat(api[v])) - oldVal({ urn, name: 'KS5_STUDEST_25' }, v))).toBeLessThanOrEqual(1);
    expect(Math.round(parseFloat(api.TOT_HEPER))).toBe(oldVal({ urn, name: 'KS5_STUDEST_25' }, 'TOT_HEPER'));   // the headline figure is exact
  });
});

describe('suppressed values are absent, never zero', () => {
  test('DfE codes (c = suppressed, z = not applicable, x) become missing variables', () => {
    const rows = [{ period: '2023/2024', f: { 'Destination measure': 'UK higher education institution' }, v: { pupil_percent: 'c', cohort_count: '1' } }];
    expect(buildDestinations1618Namespace(rows)).toEqual([]);
  });
});

describe('getEesSchoolPerformance with the extra data sets', () => {
  /** Serves the recorded fixtures; performance data sets are answered empty (not under test here). */
  const server = (urn, { fail = [] } = {}) => async (url) => {
    for (const [key, spec] of Object.entries(EES_EXTRA)) {
      if (!url.includes(spec.dataSetId)) continue;
      if (fail.includes(key)) return null;
      if (url.endsWith('/meta')) return json(`ees/EXTRA-${key}-meta.json`);
      return json(`ees/EXTRA-${key}-${urn}.json`);
    }
    return { results: [] };
  };

  test('state secondary: census + KS4 destinations, no 16-18 query (no sixth form)', async () => {
    const { namespaces, status } = await getEesSchoolPerformance('145217', { fetchJson: server('145217') });
    expect(status).toMatchObject({ CENSUS: 'ok', KS4_DEST: 'ok' });
    expect(status).not.toHaveProperty('DEST_1618');
    expect(toMap(namespaces.CENSUS_25).NOR).toBe('1252');
    expect(toMap(namespaces.KS4_PUPDEST_25).DEST_LEAVERS_YEAR).toBe('2024');
  });

  test('independent all-through (Caterham): census + 16-18 destinations; KS4 destinations report no rows', async () => {
    const { namespaces, status } = await getEesSchoolPerformance('125427', { fetchJson: server('125427') });
    expect(status).toMatchObject({ CENSUS: 'ok', KS4_DEST: 'no_rows', DEST_1618: 'ok' });
    expect(Object.keys(namespaces)).toEqual(expect.arrayContaining(['CENSUS_25', 'KS5_STUDEST_25']));
    expect(namespaces).not.toHaveProperty('KS4_PUPDEST_25');
  });

  test('one extra source failing does not take the others down, and is reported', async () => {
    const { namespaces, status } = await getEesSchoolPerformance('125427', { fetchJson: server('125427', { fail: ['CENSUS'] }) });
    expect(status).toMatchObject({ CENSUS: 'fail', DEST_1618: 'ok' });
    expect(namespaces).not.toHaveProperty('CENSUS_25');
    expect(namespaces).toHaveProperty('KS5_STUDEST_25');
  });

  test('the metadata is fetched once per data set, however many schools are asked about', async () => {
    let metaCalls = 0;
    const fetchJson = async (url) => { if (url.endsWith('/meta')) metaCalls++; return server('145217')(url); };
    await getEesSchoolPerformance('145217', { fetchJson });
    await getEesSchoolPerformance('145217', { fetchJson });
    expect(metaCalls).toBe(2);   // CENSUS + KS4_DEST once each, not four
  });

  test('phase gating: primaries ask only for the census; sixth-form colleges for census + 16-18; unknown schools for all three', () => {
    expect(extraDatasetsFor(getGiasSchool('137648'))).toEqual(['CENSUS']);
    expect(extraDatasetsFor(getGiasSchool('145005'))).toEqual(['CENSUS', 'DEST_1618']);
    expect(extraDatasetsFor(null)).toEqual(['CENSUS', 'KS4_DEST', 'DEST_1618']);
  });
});
