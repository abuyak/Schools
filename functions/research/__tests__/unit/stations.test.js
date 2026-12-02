/**
 * B4 Connectivity: the NaPTAN build helpers, the bundled register, and the stations section (stations.js).
 * No network: the walking router is replaced by a function.
 */
import { splitCsvLine, cleanName, metroKind, groupEntrances } from '../../scripts/build-stations-index.mjs';
import { loadStations, findStationsNear, stationDestinations, buildStationRows, renderStationsSection, stationsModelBlock, MODE_LABEL, STATION_RADIUS_MILES } from '../../stations.js';

// No real waiting for the walking router in unit tests (production spaces its calls over a second apart); the spacing tests pass their own values.
process.env.ROUTER_MIN_GAP_MS = '0';
process.env.ROUTER_BACKOFF_MS = '0';

describe('build helpers (scripts/build-stations-index.mjs)', () => {
  test('a CSV line with quoted commas and escaped quotes', () => {
    expect(splitCsvLine('a,"b, c",d')).toEqual(['a', 'b, c', 'd']);
    expect(splitCsvLine('"say ""hi""",x,')).toEqual(['say "hi"', 'x', '']);
  });
  test('names: the "Station" suffix goes, informative words stay', () => {
    expect(cleanName('Canada Water Station')).toBe('Canada Water');
    expect(cleanName('Surrey Quays Rail Station')).toBe('Surrey Quays');
    expect(cleanName('Abbey Road DLR Station')).toBe('Abbey Road DLR');
    expect(cleanName('Station')).toBe('Station');
  });
  test('metro stops: trams are recognised by name, everything else shares one label (NaPTAN does not say Tube vs DLR)', () => {
    expect(metroKind('Piccadilly Gardens (Manchester Metrolink)')).toBe('tram');
    expect(metroKind('Addiscombe Tram Stop')).toBe('tram');
    expect(metroKind('Heron Quays')).toBe('metro');
    expect(metroKind('Aldgate')).toBe('metro');
  });
  test('entrances of one station become one entry at their average position', () => {
    const out = groupEntrances([
      { name: 'Canada Water Station', mode: 'rail', lat: 51.4980, lon: -0.0495 }, { name: 'Canada Water Station', mode: 'rail', lat: 51.4982, lon: -0.0497 }, { name: 'Canada Water Station', mode: 'rail', lat: 51.4981, lon: -0.0496 },
    ]);
    expect(out).toEqual([{ n: 'Canada Water', m: 'rail', la: 51.49810, lo: -0.04960 }]);
  });
  test('the same name in two towns stays two stations (clustered by distance, not merged)', () => {
    const out = groupEntrances([
      { name: 'Newport Station', mode: 'rail', lat: 51.58, lon: -3.0 }, { name: 'Newport Station', mode: 'rail', lat: 52.77, lon: -2.38 },
    ]);
    expect(out).toHaveLength(2);
  });
  test('the same name in rail and metro stays two entries (they are different stops)', () => {
    const out = groupEntrances([
      { name: 'London Bridge Station', mode: 'rail', lat: 51.505, lon: -0.086 }, { name: 'London Bridge', mode: 'metro', lat: 51.5057, lon: -0.0878 },
    ]);
    expect(out.map(s => s.m).sort()).toEqual(['metro', 'rail']);
  });
});

describe('the bundled register (sources/stations-uk.json)', () => {
  const all = loadStations();
  test('a national register of a sensible size', () => {
    expect(all.length).toBeGreaterThan(2500);
    expect(all.length).toBeLessThan(6000);
    for (const m of ['rail', 'metro', 'tram']) expect(all.some(s => s.m === m)).toBe(true);
  });
  test('every entry has a name, a mode and a position inside the UK', () => {
    for (const s of all) {
      expect(typeof s.n).toBe('string'); expect(s.n.length).toBeGreaterThan(1);
      expect(['rail', 'metro', 'tram']).toContain(s.m);
      expect(s.la).toBeGreaterThan(49.5); expect(s.la).toBeLessThan(61); expect(s.lo).toBeGreaterThan(-8.5); expect(s.lo).toBeLessThan(2);
    }
  });
  test('known places: Reigate (Surrey) has Reigate station under a kilometre away; central London has many stops', () => {
    const near = findStationsNear(51.2376, -0.2058, { radiusMiles: 1 });
    expect(near[0].name).toMatch(/Reigate/);
    expect(findStationsNear(51.5033, -0.1195, { radiusMiles: 1, limit: 50 }).length).toBeGreaterThan(5);
  });
  test('a remote spot has none within two miles', () => {
    expect(findStationsNear(57.1, -5.0, { radiusMiles: STATION_RADIUS_MILES })).toEqual([]);   // the Highlands
  });
});

describe('buildStationRows', () => {
  const origin = { lat: 51.5019, lon: -0.0366 };
  const stations = [
    { n: 'Near But Far By Foot', m: 'rail', la: 51.5030, lo: -0.0360 },
    { n: 'Far But Easy', m: 'metro', la: 51.5100, lo: -0.0366 },
    { n: 'Tram Stop', m: 'tram', la: 51.5040, lo: -0.0400 },
  ];
  // routes: coordinate order = origin, then candidates in straight-line order
  const router = (minutes) => async (url) => {
    const n = url.split('/').pop().split('?')[0].split(';').length - 1;
    return { ok: true, json: async () => ({ code: 'Ok', distances: [[0, ...Array.from({ length: n }, (_, i) => minutes[i] * 80)]], durations: [[0, ...Array.from({ length: n }, (_, i) => minutes[i] * 60)]] }) };
  };
  test('sorted by WALKING time, not straight-line distance, and a big detour is flagged', async () => {
    // straight-line order: Near(0.09mi), Tram(0.18), Far(0.55). walks: 40 min, 6 min, 12 min
    const { rows, walkingAvailable } = await buildStationRows({ origin, stations, fetchFn: router([40, 6, 12]) });
    expect(walkingAvailable).toBe(true);
    expect(rows.map(r => r.name)).toEqual(['Tram Stop', 'Far But Easy', 'Near But Far By Foot']);
    expect(rows.find(r => r.name === 'Near But Far By Foot').detour).toBe(true);
    expect(rows.find(r => r.name === 'Tram Stop').detour).toBe(false);
  });
  test('router down → straight-line order, marked, nothing invented', async () => {
    const { rows, walkingAvailable } = await buildStationRows({ origin, stations, fetchFn: async () => ({ ok: false, status: 503 }) });
    expect(walkingAvailable).toBe(false);
    expect(rows.map(r => r.name)).toEqual(['Near But Far By Foot', 'Tram Stop', 'Far But Easy']);
    expect(rows.every(r => r.walk === null)).toBe(true);
  });
  test('at most eight are shown; none nearby → an empty list, not an error', async () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ n: `S${i}`, m: 'rail', la: 51.502 + i * 0.001, lo: -0.0366 }));
    const { rows } = await buildStationRows({ origin, stations: many, fetchFn: router(Array.from({ length: 14 }, (_, i) => 5 + i)) });
    expect(rows).toHaveLength(8);
    expect((await buildStationRows({ origin: { lat: 57.1, lon: -5.0 }, stations, fetchFn: router([1]) })).rows).toEqual([]);
  });
  test('the walk lookup is ONE request for all candidates and the reason for a failure is logged', async () => {
    let calls = 0; const events = [];
    await buildStationRows({ origin, stations, fetchFn: async () => { calls++; return { ok: false, status: 403 }; }, log: (e, d) => events.push([e, d]) });
    expect(calls).toBe(1);
    expect(events.find(([e]) => e === 'stations_walking')[1]).toMatchObject({ available: false, reason: 'HTTP 403' });
  });
});

describe('the section', () => {
  const rows = [
    { id: 'a', name: 'Canada Water', mode: 'rail', straightMi: 0.6, walk: { miles: 0.8, minutes: 17 }, detour: false },
    { id: 'b', name: 'Heron Quays', mode: 'metro', straightMi: 0.7, walk: { miles: 1.1, minutes: 25 }, detour: true },
    { id: 'c', name: 'Some Tram', mode: 'tram', straightMi: 0.9, walk: { miles: 1.0, minutes: 22 }, detour: false },
  ];
  const body = renderStationsSection({ rows, walkingAvailable: true }, 'SE16 5LQ');
  test('a table of station, type and walk, with the detour marked', () => {
    expect(body).toContain('| Station | Type | Walk |');
    expect(body).toContain('| **Canada Water** | Rail station | 0.8 mi · 17 min |');
    expect(body).toContain('| **Heron Quays** | Underground, DLR or metro stop | 1.1 mi · 25 min ⚠ |');
    expect(body).toContain('| **Some Tram** | Tram stop | 1.0 mi · 22 min |');
    expect(MODE_LABEL.rail).toBe('Rail station');
  });
  test('says plainly what it is NOT: stations only, no timetables, frequency, lines or journey times, no buses', () => {
    expect(body).toMatch(/\*\*Stations only\.\*\* We do not have timetables, how often trains run, which lines call, or journey times/);
    expect(body).toMatch(/Some stations also have Underground or DLR services that the register does not list separately/);
    expect(body).toMatch(/Bus routes are not shown/);
  });
  test('router down: straight-line distances with an asterisk and the reason', () => {
    const b = renderStationsSection({ rows: rows.map(r => ({ ...r, walk: null, detour: false })), walkingAvailable: false }, 'X');
    expect(b).toContain('0.6 mi*');
    expect(b).toMatch(/_\*Straight-line distances/);
  });
  test('none within two miles / lookup failed: honest one-liners', () => {
    expect(renderStationsSection({ rows: [], walkingAvailable: true }, 'EH1')).toMatch(/No rail, Tube, DLR or tram station within 2 miles of EH1/);
    expect(renderStationsSection(null)).toMatch(/could not be looked up/);
  });
  test('what the model is told: the nearest five, and that there is NO timetable or line information', () => {
    const t = stationsModelBlock({ rows, walkingAvailable: true });
    expect(t).toContain('Canada Water (rail station): 0.8 mi, 17 min walk');
    expect(t).toContain('Heron Quays (Underground/DLR/metro stop): 1.1 mi, 25 min walk (LONG DETOUR)');
    expect(t).toMatch(/NO timetables, service frequency, line information or journey times/);
    expect(stationsModelBlock(null)).toMatch(/Make no claim about rail, Tube or tram access/);
  });
});

describe('one router request for the whole search', () => {
  const origin = { lat: 51.5019, lon: -0.0366 };
  const stations = [{ n: 'Canada Water', m: 'rail', la: 51.4980, lo: -0.0495 }, { n: 'Heron Quays', m: 'metro', la: 51.5033, lo: -0.0215 }];

  test('stationDestinations: the nearest stations shaped like schools (id as urn), ready to join the schools in ONE request', () => {
    const d = stationDestinations(origin, { stations });
    expect(d.map(x => x.urn)).toEqual(expect.arrayContaining(['st0', 'st1']));
    for (const x of d) { expect(typeof x.lat).toBe('number'); expect(typeof x.lon).toBe('number'); }
  });

  test('given the shared walking result, buildStationRows makes NO request of its own', async () => {
    const walking = { map: new Map([['st0', { miles: 0.8, minutes: 17 }], ['st1', { miles: 1.0, minutes: 22 }]]) };
    const r = await buildStationRows({ origin, stations, walking, fetchFn: async () => { throw new Error('must not be called'); } });
    expect(r.walkingAvailable).toBe(true);
    expect(r.rows.map(x => [x.name, Math.round(x.walk.minutes)])).toEqual([['Canada Water', 17], ['Heron Quays', 22]]);
  });

  test('the shared request failed: the stations fall back to straight lines and carry the reason the router gave', async () => {
    const r = await buildStationRows({ origin, stations, walking: { map: null, reason: 'TimeoutError: The operation was aborted due to timeout' }, fetchFn: async () => { throw new Error('must not be called'); } });
    expect(r.walkingAvailable).toBe(false);
    expect(r.walkingReason).toMatch(/^TimeoutError/);
    expect(r.rows.every(x => x.walk === null)).toBe(true);
    expect(renderStationsSection(r, 'X')).toMatch(/did not answer: TimeoutError/);
  });
});
