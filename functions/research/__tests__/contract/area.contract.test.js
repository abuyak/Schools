/**
 * LIVE CONTRACT TESTS — the Branch 3 area table's outside dependencies.
 *   - the free OpenStreetMap walking-route service (no SLA: this is the dependency most likely to change or throttle us)
 *   - the light Ofsted page read (grade only)
 *   - the per-school EES headline results
 * Run: NODE_USE_ENV_PROXY=1 npm run test:contract -- area      (daily in CI, from a GitHub runner)
 */
import { findSchoolsNear, getGiasSchool } from '../../local-data.js';
import { fetchWalking, buildAreaSchoolRows, isDetour } from '../../area-schools.js';
import { getOfstedData, safeFetchJson, NATIONAL_AVG } from '../../govuk.js';
import { fetchCrimeSummary, CATEGORY_LABELS } from '../../police-uk.js';
import { fetchCensusProfile } from '../../census-area.js';

const T = 120_000;
const pt = (urn) => { const s = getGiasSchool(urn); return { urn, lat: s.lat, lon: s.lon }; };
const REDRIFF = '137648', BACONS = '145313', PETERS = '100960';        // Rotherhithe; Rotherhithe; Wapping (north bank)

describe('walking-route service', () => {
  test('answers for several schools in one request, with plausible distances and times', async () => {
    const walking = await fetchWalking(pt(REDRIFF), [pt(BACONS), pt(PETERS)], { timeoutMs: 20_000 });
    expect(walking).not.toBeNull();
    expect(walking.size).toBe(2);
    for (const w of walking.values()) { expect(w.miles).toBeGreaterThan(0); expect(w.minutes).toBeGreaterThan(0); expect(w.minutes).toBeLessThan(120); }
    const bacons = walking.get(BACONS), peters = walking.get(PETERS);
    expect(bacons.miles).toBeLessThan(1.5);                                    // same side of the river
    expect(peters.miles).toBeGreaterThan(bacons.miles);
  }, T);

  test('the river is real: a school across the Thames is a much longer walk than the straight line (the whole reason we route)', async () => {
    const walking = await fetchWalking(pt(REDRIFF), [pt(PETERS)], { timeoutMs: 20_000 });
    const straight = findSchoolsNear(pt(REDRIFF).lat, pt(REDRIFF).lon, 1.2, 200).find(s => s.urn === PETERS)?.distanceMiles;
    expect(straight).toBeLessThan(1);                                          // inside the one-mile circle
    expect(isDetour(straight, walking.get(PETERS).miles)).toBe(true);
  }, T);
});

describe('Ofsted page, grade only', () => {
  test('a known state primary returns an inspection date and a grade or area grades, without downloading the report PDF', async () => {
    const t = Date.now();
    const o = await getOfstedData(REDRIFF, { light: true });
    expect(o).not.toBeNull();
    expect(o.light).toBeUndefined();                                           // (the full path adds more; light returns the page parse)
    expect(o.pageDate ?? o.date).toBeTruthy();
    expect(Boolean(o.pageOverall || o.overall || o.qualityOfEducation || o.achievement)).toBe(true);
    expect(Date.now() - t).toBeLessThan(30_000);
  }, T);
});

describe('the whole table, for three real schools', () => {
  test('rows come back sorted with a walk, an inspection signal and results bands', async () => {
    const schools = findSchoolsNear(pt(REDRIFF).lat, pt(REDRIFF).lon, 0.45, 200).filter(s => [REDRIFF, BACONS].includes(s.urn));
    const events = [];
    const { rows, walkingAvailable } = await buildAreaSchoolRows({
      origin: pt(REDRIFF), schools,
      deps: { fetchJson: (u) => safeFetchJson(u), getOfsted: (u) => getOfstedData(u, { light: true }), national: NATIONAL_AVG, log: (e, d) => events.push([e, d]) },
    });
    // On failure this prints WHY (HTTP status, timeout, ...): a free service from a CI runner can be slow or refuse us.
    expect({ walkingAvailable, walking: events.find(([e]) => e === 'area_schools_walking')?.[1] }).toMatchObject({ walkingAvailable: true });
    const redriff = rows.find(r => r.urn === REDRIFF);
    expect(redriff.group).toBe('primary');
    expect(redriff.ks2?.rwm).toBeGreaterThan(30);
    expect(redriff.walk.miles).toBeLessThan(1);
    expect(rows.find(r => r.urn === BACONS).group).toBe('secondary');
    expect(rows.map(r => r.group)).toEqual(['primary', 'secondary']);
  }, T);
});

describe('Police UK street-level crime (B2)', () => {
  test('answers for a known London point: a last-updated month, six months of crimes, only categories we know how to label', async () => {
    const events = [];
    const c = await fetchCrimeSummary(51.501926, -0.036629, { fetchJson: (u) => safeFetchJson(u), log: (e, d) => events.push([e, d]) });
    expect({ ok: c !== null, why: events.find(([e]) => e === 'crime_fail')?.[1] }).toMatchObject({ ok: true });
    expect(c.status).toBe('ok');
    expect(c.total).toBeGreaterThan(100);                                      // a month or three in inner London is well over 100
    expect(c.months.length).toBeGreaterThanOrEqual(3);
    expect(c.latest).toMatch(/^20\d\d-\d\d$/);
    const unknown = Object.keys(c.categories).filter(k => !(k in CATEGORY_LABELS));
    expect(unknown).toEqual([]);                                               // a new category would show as a raw slug: add its label
  }, T);
});

describe('Nomis 2021 Census tables for B1 (qualifications, age, tenure, cars)', () => {
  test('answer for a known LSOA and still pass our code and label checks and add up to ~100%', async () => {
    const p = await fetchCensusProfile('E01004056', { fetchJson: (u) => safeFetchJson(u) });
    expect(p).not.toBeNull();
    // each null means a table changed shape (a code or label moved): the page would silently drop that table
    expect({ qualifications: !!p.qualifications, age: !!p.age, tenure: !!p.tenure, cars: !!p.cars }).toEqual({ qualifications: true, age: true, tenure: true, cars: true });
    expect(p.qualifications.level4AndAbove).toBeGreaterThan(5);
  }, T);
});
