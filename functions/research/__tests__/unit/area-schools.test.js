/**
 * Branch 3 area table: the fixed criteria, phase grouping, walking-distance logic and sorting (area-schools.js).
 * Pure functions plus one injected fetch: no network.
 */
import { jest } from '@jest/globals';
import {
  classifySchool, bandPrimaryResults, bandSecondaryResults, bandOfsted, bandReportCard, overallBand, isDetour,
  inspectionSignal, fetchWalking, fetchWalkingBatch, WALK_TIMEOUT_MS, mapLimit, GROUPS, buildAreaSchoolRows,
} from '../../area-schools.js';

// No real waiting for the walking router in unit tests (production spaces its calls over a second apart); the spacing tests pass their own values.
process.env.ROUTER_MIN_GAP_MS = '0';
process.env.ROUTER_BACKOFF_MS = '0';

const sch = (o) => ({ 'TypeOfEstablishment (name)': 'Community school', 'PhaseOfEducation (name)': 'Primary', StatutoryLowAge: 3, StatutoryHighAge: 11, ...o });
const NOW = Date.parse('2026-12-01');

describe('phase comes from the age range, so no school type is lost', () => {
  test.each([
    ['primary 3–11', sch({}), 'primary'],
    ['infant 3–7', sch({ StatutoryHighAge: 7 }), 'primary'],
    ['junior 7–11', sch({ StatutoryLowAge: 7 }), 'primary'],
    ['secondary 11–16', sch({ 'PhaseOfEducation (name)': 'Secondary', StatutoryLowAge: 11, StatutoryHighAge: 16 }), 'secondary'],
    ['secondary with sixth form 11–19', sch({ 'PhaseOfEducation (name)': 'Secondary', StatutoryLowAge: 11, StatutoryHighAge: 19 }), 'secondary'],
    ['ALL-THROUGH 4–18 (an academy)', sch({ 'TypeOfEstablishment (name)': 'Academy converter', 'PhaseOfEducation (name)': 'All-through', StatutoryLowAge: 4, StatutoryHighAge: 18 }), 'all-through'],
    ['all-through even if GIAS says "Not applicable" (3–16)', sch({ 'PhaseOfEducation (name)': 'Not applicable', StatutoryLowAge: 3, StatutoryHighAge: 16 }), 'all-through'],
    ['sixth-form college 16–19', sch({ 'PhaseOfEducation (name)': '16 plus', StatutoryLowAge: 16, StatutoryHighAge: 19 }), 'sixth-form'],
    ['special school', sch({ 'TypeOfEstablishment (name)': 'Community special school', StatutoryLowAge: 5, StatutoryHighAge: 16 }), 'special'],
    ['independent special beats independent', sch({ 'TypeOfEstablishment (name)': 'Other independent special school' }), 'special'],
    ['independent', sch({ 'TypeOfEstablishment (name)': 'Other independent school', StatutoryLowAge: 4, StatutoryHighAge: 18 }), 'independent'],
    ['nursery', sch({ 'PhaseOfEducation (name)': 'Nursery', StatutoryLowAge: 2, StatutoryHighAge: 4 }), 'nursery'],
    ['middle school 9–13', sch({ StatutoryLowAge: 9, StatutoryHighAge: 13 }), 'other'],
    ['no ages', sch({ StatutoryLowAge: undefined, StatutoryHighAge: undefined }), 'other'],
  ])('%s', (_n, school, want) => expect(classifySchool(school)).toBe(want));

  test('groups are ordered primary, secondary, all-through, sixth form, then the unscored ones', () => {
    expect(Object.keys(GROUPS)).toEqual(['primary', 'secondary', 'all-through', 'sixth-form', 'special', 'independent', 'nursery', 'other']);
    expect(['primary', 'secondary', 'all-through'].every(g => GROUPS[g].scored)).toBe(true);
    expect(['sixth-form', 'special', 'independent', 'nursery', 'other'].some(g => GROUPS[g].scored)).toBe(false);
  });
});

describe('the fixed criteria', () => {
  test('primary: reading, writing & maths vs the national figure (62)', () => {
    expect([75, 72, 62, 60, 52, 51].map(x => bandPrimaryResults(x, 62))).toEqual(['strong', 'strong', 'good', 'mixed', 'mixed', 'weak']);
    expect(bandPrimaryResults(null, 62)).toBeNull();
  });
  test('secondary: Attainment 8 vs the national average (46.1)', () => {
    expect([52, 51.1, 46.1, 41.1, 41.0].map(x => bandSecondaryResults(x, 46.1))).toEqual(['strong', 'strong', 'good', 'mixed', 'weak']);
    expect(bandSecondaryResults(undefined, 46.1)).toBeNull();
  });
  test('Ofsted overall grades map to bands; anything else is not banded', () => {
    expect(['Outstanding', 'Good', 'Requires improvement', 'Inadequate', 'Ungraded inspection', null].map(bandOfsted)).toEqual(['strong', 'good', 'mixed', 'weak', null, null]);
  });
  test('report cards: the average of the areas present', () => {
    expect(bandReportCard({ achievement: 'Exceptional', inclusion: 'Exceptional' })).toBe('strong');
    expect(bandReportCard({ achievement: 'Strong standard', inclusion: 'Expected standard' })).toBe('good');
    expect(bandReportCard({ achievement: 'Needs attention', inclusion: 'Needs attention' })).toBe('mixed');
    expect(bandReportCard({ achievement: 'Urgent improvement' })).toBe('weak');
    expect(bandReportCard({})).toBeNull();
  });
  test('overall: the rounded average of what could be scored; nothing scored → no band', () => {
    expect(overallBand(['strong', 'good'])).toBe('strong');   // 2.5 rounds up
    expect(overallBand(['strong', 'mixed'])).toBe('good');    // 2.0
    expect(overallBand(['good', null, undefined])).toBe('good');
    expect(overallBand([null, null])).toBeNull();
  });
});

describe('inspection evidence: newest first, and a stale grade is never presented as current', () => {
  test('the latest inspection\'s own overall grade wins', () => {
    expect(inspectionSignal({ pageOverall: 'Outstanding', pageDate: '12 March 2024', overall: 'Outstanding', date: '12 March 2024' }, NOW)).toMatchObject({ band: 'strong', text: 'Outstanding (March 2024)', basis: 'overall' });
  });
  test('no overall but four old-framework area grades: their average, labelled as such', () => {
    const o = { pageOverall: null, pageDate: '1 April 2025', qualityOfEducation: 'Outstanding', behaviour: 'Outstanding', personalDevelopment: 'Outstanding', leadership: 'Outstanding', overall: 'Good', date: '1 February 2011' };
    expect(inspectionSignal(o, NOW)).toMatchObject({ band: 'strong', text: 'Strong (from area grades, April 2025)', basis: 'areas' });   // NOT the 2011 "Good"
  });
  test('report card areas', () => {
    expect(inspectionSignal({ pageOverall: null, pageDate: '5 May 2026', achievement: 'Strong standard', inclusion: 'Expected standard', overall: null }, NOW)).toMatchObject({ band: 'good', basis: 'report-card' });
  });
  test('an older graded inspection within six years still counts…', () => {
    expect(inspectionSignal({ overall: 'Good', date: '6 February 2023' }, NOW)).toMatchObject({ band: 'good', text: 'Good (February 2023)' });
  });
  test('…but one more than six years old is shown, labelled "out of date", and NOT banded', () => {
    expect(inspectionSignal({ overall: 'Good', date: '10 June 2013' }, NOW)).toEqual({ band: null, text: 'Good (June 2013, out of date)', basis: 'stale' });
  });
  test('an ungraded visit is shown as one; nothing at all is null', () => {
    expect(inspectionSignal({ overall: 'Ungraded inspection', date: '9 September 2026', pageDate: '9 September 2026' }, NOW)).toMatchObject({ band: null, text: 'ungraded visit (September 2026)' });
    expect(inspectionSignal(null, NOW)).toBeNull();
  });
});

describe('walking distance: a river, railway or tunnel makes the walk much longer than the line', () => {
  test('flagged when at least 1.5x the straight line AND at least 0.3 mi further', () => {
    expect(isDetour(0.85, 1.76)).toBe(true);     // St Peter's London Docks, across the Thames
    expect(isDetour(0.24, 0.37)).toBe(false);    // 1.5x but only 0.13 mi further: not worth flagging
    expect(isDetour(0.5, 0.6)).toBe(false);
    expect(isDetour(0.5, null)).toBe(false);
  });

  const origin = { lat: 51.5, lon: -0.05 };
  const schools = [{ urn: 'A', lat: 51.51, lon: -0.05 }, { urn: 'B', lat: 51.5, lon: -0.04 }];
  test('one request for all schools; metres and seconds become miles and minutes', async () => {
    const calls = [];
    const fetchFn = async (url) => { calls.push(url); return { ok: true, json: async () => ({ code: 'Ok', distances: [[0, 1609.344, 3218.688]], durations: [[0, 600, 1500]] }) }; };
    const m = await fetchWalking(origin, schools, { fetchFn });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('-0.05,51.5;-0.05,51.51;-0.04,51.5');           // origin first, then each school (lon,lat)
    expect(m.get('A')).toEqual({ miles: 1, minutes: 10 });
    expect(m.get('B')).toEqual({ miles: 2, minutes: 25 });
  });
  test('a 5xx is retried once (free service, no SLA); a success on the retry is used', async () => {
    let n = 0;
    const fetchFn = async () => { n++; if (n === 1) return { ok: false, status: 503 }; return { ok: true, json: async () => ({ code: 'Ok', distances: [[0, 1609.344, 1609.344]], durations: [[0, 60, 60]] }) }; };
    const outcome = {};
    const m = await fetchWalking(origin, schools, { fetchFn, outcome });
    expect(n).toBe(2);
    expect(m.get('A').miles).toBe(1);
    expect(outcome.reason).toBeUndefined();
  });
  test('a TIMEOUT is NOT retried: the router holds a second request for ~10 s, so asking again only queues behind it (and doubles the wait)', async () => {
    let n = 0;
    const fetchFn = async () => { n++; throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }); };
    const outcome = {};
    expect(await fetchWalking(origin, schools, { fetchFn, outcome })).toBeNull();
    expect(n).toBe(1);
    expect(outcome.reason).toMatch(/^TimeoutError/);
  });
  test('the default timeout is long enough for a request the router HOLDS for ~10 s (it was 8 s, and every held request timed out)', async () => {
    const spy = jest.spyOn(AbortSignal, 'timeout');
    try {
      await fetchWalking(origin, [schools[0]], { fetchFn: async () => ({ ok: true, json: async () => ({ code: 'Ok', distances: [[0, 800]], durations: [[0, 600]] }) }) });
      expect(spy).toHaveBeenCalledWith(WALK_TIMEOUT_MS);
      expect(WALK_TIMEOUT_MS).toBeGreaterThanOrEqual(12000);
    } finally { spy.mockRestore(); }
  });
  test('fetchWalkingBatch: ONE request for everything, and a failure carries its reason', async () => {
    let calls = 0;
    const ok = async () => { calls++; return { ok: true, json: async () => ({ code: 'Ok', distances: [[0, 800, 1600, 2400]], durations: [[0, 600, 1200, 1800]] }) }; };
    const dests = [{ urn: 'A', lat: 1, lon: 1 }, { urn: 'B', lat: 2, lon: 2 }, { urn: 'st7', lat: 3, lon: 3 }];     // two schools and a station in the same request
    const r = await fetchWalkingBatch(origin, dests, { fetchFn: ok });
    expect(calls).toBe(1);
    expect([...r.map.keys()]).toEqual(['A', 'B', 'st7']);
    expect(r.reason).toBeUndefined();
    const bad = await fetchWalkingBatch(origin, dests, { fetchFn: async () => ({ ok: false, status: 403 }) });
    expect(bad).toEqual({ map: null, reason: 'HTTP 403' });
  });
  test('two lookups at the same instant take turns: never two in flight at once (the schools table and the stations share one free router)', async () => {
    let inFlight = 0, peak = 0;
    const fetchFn = async () => { inFlight++; peak = Math.max(peak, inFlight); await new Promise(r => setTimeout(r, 20)); inFlight--; return { ok: true, json: async () => ({ code: 'Ok', distances: [[0, 800]], durations: [[0, 600]] }) }; };
    const [a, b, c] = await Promise.all([fetchWalking(origin, [schools[0]], { fetchFn }), fetchWalking(origin, [schools[0]], { fetchFn }), fetchWalking(origin, [schools[0]], { fetchFn })]);
    expect(peak).toBe(1);
    expect([a, b, c].every(m => m instanceof Map)).toBe(true);
  });
  test('a failed lookup does not block the next one in the queue', async () => {
    const bad = fetchWalking(origin, schools, { fetchFn: async () => { throw new Error('boom'); }, retries: 0 });
    const good = fetchWalking(origin, [schools[0]], { fetchFn: async () => ({ ok: true, json: async () => ({ code: 'Ok', distances: [[0, 800]], durations: [[0, 600]] }) }) });
    expect(await bad).toBeNull();
    expect((await good) instanceof Map).toBe(true);
  });
  test('calls keep a gap between them: the router allows about one request a second (live, the second call within half a second got HTTP 429 every time)', async () => {
    const starts = [];
    const fetchFn = async () => { starts.push(Date.now()); return { ok: true, json: async () => ({ code: 'Ok', distances: [[0, 800]], durations: [[0, 600]] }) }; };
    await Promise.all([fetchWalking(origin, [schools[0]], { fetchFn, minGapMs: 150 }), fetchWalking(origin, [schools[0]], { fetchFn, minGapMs: 150 }), fetchWalking(origin, [schools[0]], { fetchFn, minGapMs: 150 })]);
    expect(starts).toHaveLength(3);
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(140);
    expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(140);
  });
  test('HTTP 429: it waits as long as the router asks (Retry-After, in seconds), then succeeds', async () => {
    const times = []; let n = 0;
    const fetchFn = async () => { times.push(Date.now()); return n++ === 0 ? { ok: false, status: 429, headers: new Headers({ 'retry-after': '0.2' }) } : { ok: true, json: async () => ({ code: 'Ok', distances: [[0, 800]], durations: [[0, 600]] }) }; };
    const o = {}; const m = await fetchWalking(origin, [schools[0]], { fetchFn, outcome: o, backoffMs: 10, minGapMs: 0 });
    expect(m instanceof Map).toBe(true);
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(190);
    expect(o.reason).toBeUndefined();                                           // it recovered, so no failure is reported
  });
  test('HTTP 429 that does not clear: the reason on the page says so (HTTP 429), never a made-up walk', async () => {
    const o = {}; const m = await fetchWalking(origin, [schools[0]], { fetchFn: async () => ({ ok: false, status: 429 }), outcome: o, backoffMs: 1, minGapMs: 0 });
    expect(m).toBeNull(); expect(o.reason).toBe('HTTP 429');
  });
  test('a 429 or 5xx is retried after a pause, not instantly', async () => {
    const times = []; let n = 0;
    const fetchFn = async () => { times.push(Date.now()); return n++ === 0 ? { ok: false, status: 429 } : { ok: true, json: async () => ({ code: 'Ok', distances: [[0, 800]], durations: [[0, 600]] }) }; };
    const m = await fetchWalking(origin, [schools[0]], { fetchFn, backoffMs: 60 });
    expect(m instanceof Map).toBe(true);
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(55);
  });
  test('the reason for a failure is recorded (so the log says why, not just "unavailable")', async () => {
    const o1 = {}; await fetchWalking(origin, schools, { fetchFn: async () => ({ ok: false, status: 403 }), outcome: o1 });
    expect(o1.reason).toBe('HTTP 403');                                         // a block is not retried
    const o2 = {}; let calls = 0; await fetchWalking(origin, schools, { fetchFn: async () => { calls++; return { ok: false, status: 503 }; }, outcome: o2 });
    expect(calls).toBe(2); expect(o2.reason).toBe('HTTP 503');                  // a 5xx is retried once, then reported
    const o3 = {}; await fetchWalking(origin, schools, { fetchFn: async () => { throw Object.assign(new Error('The operation timed out'), { name: 'TimeoutError' }); }, outcome: o3 });
    expect(o3.reason).toMatch(/^TimeoutError/);
    const o4 = {}; await fetchWalking(origin, schools, { fetchFn: async () => ({ ok: true, json: async () => ({ code: 'NoRoute' }) }), outcome: o4 });
    expect(o4.reason).toBe('routing code NoRoute');
  });
  test.each([
    ['an HTTP error', async () => ({ ok: false })],
    ['a routing error code', async () => ({ ok: true, json: async () => ({ code: 'NoRoute' }) })],
    ['a network failure', async () => { throw new Error('down'); }],
  ])('%s → null, so the table falls back to labelled straight-line distances', async (_n, fetchFn) => {
    expect(await fetchWalking(origin, schools, { fetchFn })).toBeNull();
  });
});

describe('mapLimit', () => {
  test('keeps order and never runs more than n at once', async () => {
    let live = 0, peak = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (x) => { live++; peak = Math.max(peak, live); await new Promise(r => setTimeout(r, 5)); live--; return x * 2; });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14]);
    expect(peak).toBeLessThanOrEqual(3);
  });
});

describe('buildAreaSchoolRows: sorting, scoring and what is NOT scored', () => {
  const national = { KS2: { PTRWM_EXP: 62 }, KS4: { ATT8SCR: 46.1 } };
  const mk = (urn, name, o = {}) => ({ urn, EstablishmentName: name, lat: 51.5, lon: -0.05, distanceMiles: 0.5, 'EstablishmentStatus (name)': 'Open', ...sch({}), ...o });
  const schools = [
    mk('1', 'Zed Independent', { 'TypeOfEstablishment (name)': 'Other independent school', distanceMiles: 0.1 }),
    mk('2', 'Far Primary', { distanceMiles: 0.9 }),
    mk('3', 'The All-Through Academy', { 'TypeOfEstablishment (name)': 'Academy converter', 'PhaseOfEducation (name)': 'All-through', StatutoryLowAge: 4, StatutoryHighAge: 18, distanceMiles: 0.6 }),
    mk('4', 'Near Primary', { distanceMiles: 0.2 }),
    mk('5', 'Big Secondary', { 'PhaseOfEducation (name)': 'Secondary', StatutoryLowAge: 11, StatutoryHighAge: 18, distanceMiles: 0.3 }),
  ];
  const deps = (extra = {}) => ({
    national, log: () => {}, now: NOW,
    fetchFn: async () => ({ ok: false }),                       // walking service down → straight-line distances
    fetchJson: async () => null,
    getOfsted: async () => ({ pageOverall: 'Good', pageDate: '1 March 2025', overall: 'Good', date: '1 March 2025' }),
    ...extra,
  });

  test('one table sorted by phase group, then nearest first — the all-through school is between secondary and the unscored', async () => {
    const { rows, walkingAvailable } = await buildAreaSchoolRows({ origin: { lat: 51.5, lon: -0.05 }, schools, deps: deps() });
    expect(walkingAvailable).toBe(false);
    expect(rows.map(r => `${r.group}:${r.name}`)).toEqual([
      'primary:Near Primary', 'primary:Far Primary', 'secondary:Big Secondary', 'all-through:The All-Through Academy', 'independent:Zed Independent',
    ]);
  });
  test('independent schools are banded like any school (see area-independents.test.js) but are not state schools', async () => {
    const { rows } = await buildAreaSchoolRows({ origin: { lat: 51.5, lon: -0.05 }, schools, deps: deps() });
    const ind = rows.find(r => r.urn === '1');
    expect(ind.group).toBe('independent');
    expect(ind.independent).toBe(true);
  });
  test('an all-through school is looked up for ALL its key stages; a primary only KS2; a secondary KS4 (and A-level if it goes to 18)', async () => {
    const urls = [];
    const fetchJson = async (u) => { urls.push(u); return { results: [] }; };
    await buildAreaSchoolRows({ origin: { lat: 51.5, lon: -0.05 }, schools, deps: deps({ fetchJson }) });
    const per = (urn) => urls.filter(u => u.includes(`%7C${urn}`)).length;
    expect(per('3')).toBe(3);                                       // all-through to 18: KS2, KS4 and A-level (the measures follow the key stages taught)
    expect(per('4')).toBe(1);
    expect(per('5')).toBe(2);                                       // a secondary to 18: Attainment 8 and A-level
    expect(per('1')).toBe(0);
  });
  test('a failing Ofsted lookup does not lose the school', async () => {
    const { rows } = await buildAreaSchoolRows({ origin: { lat: 51.5, lon: -0.05 }, schools, deps: deps({ getOfsted: async () => { throw new Error('boom'); } }) });
    expect(rows).toHaveLength(5);
    expect(rows.find(r => r.urn === '4').ofsted).toBeNull();
  });
  test('an overall band built on one measure says which (the other was missing)', async () => {
    const { rows } = await buildAreaSchoolRows({ origin: { lat: 51.5, lon: -0.05 }, schools, deps: deps() });
    expect(rows.find(r => r.urn === '4').bands).toMatchObject({ inspection: 'good', overall: 'good', basis: 'inspection only' });
  });
});
