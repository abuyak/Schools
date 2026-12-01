/**
 * B1 Area Profile census facts (census-area.js): parsing real recorded Nomis responses (one LSOA in Southwark), the safety
 * checks that leave a figure OUT rather than show it wrong, partial failure, rendering, and the qualifications accessor.
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { parseQualifications, parseAge, parseTenure, parseCars, fetchCensusProfile, renderCensusB1, areaQualifications, NOMIS } from '../../census-area.js';

const FX = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'census');
const fx = (k) => JSON.parse(readFileSync(join(FX, `E01004056-${k}.json`), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));

describe('real recorded responses (LSOA E01004056, Southwark)', () => {
  test('qualifications: each category by code, and they add up', () => {
    const q = parseQualifications(fx('qualifications'));
    expect(q).toEqual({ noQualifications: 13.5, level1AndEntry: 5.8, level2: 7.1, apprenticeship: 2.8, level3: 10.1, level4AndAbove: 57.7, other: 3.1 });
  });
  test('age: the 18 five-year bands grouped into six', () => {
    const a = parseAge(fx('age'));
    expect(a).toEqual({ under5: 5.9, age5to14: 8.1, age15to24: 9.4, age25to44: 47.2, age45to64: 20.6, age65plus: 9 });
  });
  test('tenure: the four clean groups plus rent-free', () => {
    const t = parseTenure(fx('tenure'));
    expect(t).toMatchObject({ owned: 28.4, sharedOwnership: 1.5, socialRented: 32.2, privateRented: 37.6 });
    expect(t.rentFree).toBeLessThan(1);
  });
  test('cars: none, one, two or more', () => {
    expect(parseCars(fx('cars'))).toEqual({ noCar: 49.9, oneCar: 41.6, twoOrMore: 8.5 });
  });
});

describe('a figure is left OUT rather than shown wrong', () => {
  test('a category whose LABEL is not what we expect (a code that changed meaning) → whole table null', () => {
    const d = clone(fx('qualifications'));
    d.obs.find(o => o.c2021_hiqual_8.value === 6).c2021_hiqual_8.description = 'Something else entirely';
    expect(parseQualifications(d)).toBeNull();
  });
  test('shares that do not add up to about 100 → null', () => {
    const d = clone(fx('cars'));
    d.obs.find(o => o.c2021_cars_5.value === 1).obs_value.value = '12';
    expect(parseCars(d)).toBeNull();
  });
  test('a missing category → null', () => {
    const d = clone(fx('age'));
    d.obs = d.obs.filter(o => o.c2021_age_19.value !== 7);
    expect(parseAge(d)).toBeNull();
  });
  test('empty, null or unparseable data → null, never a crash', () => {
    for (const bad of [null, undefined, {}, { obs: [] }, { obs: [{ c2021_age_19: { value: 'x' }, obs_value: { value: 'y' } }] }]) {
      expect(parseQualifications(bad)).toBeNull(); expect(parseAge(bad)).toBeNull(); expect(parseTenure(bad)).toBeNull(); expect(parseCars(bad)).toBeNull();
    }
  });
});

describe('fetchCensusProfile', () => {
  const serve = (over = {}) => async (url) => {
    for (const k of ['qualifications', 'age', 'tenure', 'cars']) if (url.includes({ qualifications: 'NM_2084_1', age: 'NM_2020_1', tenure: 'NM_2072_1', cars: 'NM_2063_1' }[k])) return k in over ? over[k] : fx(k);
    return null;
  };
  test('four requests, in parallel, for the LSOA code as given, asking for percentages', async () => {
    const urls = [];
    const p = await fetchCensusProfile('E01004056', { fetchJson: async (u) => { urls.push(u); return serve()(u); } });
    expect(urls).toHaveLength(4);
    for (const u of urls) { expect(u).toContain(`${NOMIS}/`); expect(u).toContain('geography=E01004056'); expect(u).toContain('measures=20301'); }
    expect(p).toMatchObject({ year: 2021, geography: 'LSOA', code: 'E01004056' });
    expect(p.qualifications.level4AndAbove).toBe(57.7);
  });
  test('one table failing leaves the other three (a partial profile is still useful, and honest)', async () => {
    const p = await fetchCensusProfile('E01004056', { fetchJson: serve({ tenure: null }) });
    expect(p.tenure).toBeNull();
    expect(p.age).not.toBeNull(); expect(p.qualifications).not.toBeNull(); expect(p.cars).not.toBeNull();
  });
  test('everything failing → null', async () => {
    expect(await fetchCensusProfile('E01004056', { fetchJson: async () => null })).toBeNull();
    expect(await fetchCensusProfile(null, { fetchJson: serve() })).toBeNull();
  });
});

describe('B1 rows', () => {
  let census; beforeAll(async () => { census = await fetchCensusProfile('E01004056', { fetchJson: async (u) => fx(['qualifications', 'age', 'tenure', 'cars'].find(k => u.includes({ qualifications: 'NM_2084_1', age: 'NM_2020_1', tenure: 'NM_2072_1', cars: 'NM_2063_1' }[k]))) }); });
  const text = () => renderCensusB1(census).join('\n');
  test('four tables, each with a header and real numbers', () => {
    const t = text();
    for (const h of ['| Age (Census 2021) | % of residents |', '| Highest qualification, adults 16+ (Census 2021) | % |', '| Housing, households (Census 2021) | % |', '| Cars and vans, households (Census 2021) | % |']) expect(t).toContain(h);
    expect(t).toContain('| 5 to 14 (school age) | 8.1% |');
    expect(t).toContain('| Level 4+ (degree and above) | 57.7% |');
    expect(t).toContain('| Private rented | 37.6% |');
    expect(t).toContain('| No car or van | 49.9% |');
  });
  test('Level 1 and Level 2 are shown together (up to GCSE)', () => { expect(text()).toContain('| Level 1 and 2 (up to GCSE) | 12.9% |'); });
  test('no dash cells anywhere: a figure is either there or the table is not', () => { expect(text()).not.toMatch(/\| — \|/); });
  test('it says what the numbers are: a 2021 snapshot of the immediate streets, not any school catchment', () => {
    expect(text()).toMatch(/an LSOA, about 1,500 people.*2021 snapshot of the immediate streets, not of any school catchment/);
  });
  test('only the tables that came back are shown', () => {
    const t = renderCensusB1({ ...census, tenure: null, cars: null }).join('\n');
    expect(t).toContain('Age (Census 2021)'); expect(t).not.toContain('Housing, households'); expect(t).not.toContain('Cars and vans');
  });
  test('no census → no rows', () => { expect(renderCensusB1(null)).toEqual([]); });
});

describe('areaQualifications: the census first, Crystal Roof (blocked) only as a fallback, and it says which', () => {
  const census = { qualifications: { level4AndAbove: 57.7, noQualifications: 13.5 } };
  const crystalRoof = { qualifications: { level4AndAbove: 40, noQualifications: 20, totalResidents: 300 } };
  test('census wins', () => expect(areaQualifications({ census, crystalRoof })).toMatchObject({ level4AndAbove: 57.7, source: 'Census 2021, neighbourhood (LSOA), via Nomis' }));
  test('Crystal Roof when there is no census', () => expect(areaQualifications({ crystalRoof })).toMatchObject({ level4AndAbove: 40, source: 'Census 2021, output area, via Crystal Roof' }));
  test('neither → null', () => { expect(areaQualifications({})).toBeNull(); expect(areaQualifications(null)).toBeNull(); });
});
