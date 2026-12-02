/**
 * Branch 3 B2 Crime & Safety from Police UK: month arithmetic, aggregation, honest failure, and what the page says.
 * No network: the API is replaced by a function.
 */
import { fetchCrimeSummary, renderCrimeSection, crimeModelBlock, monthsBefore, monthLabel, CATEGORY_LABELS, neighbourPoints, fetchNearbyCrime, nearbyLines, NEIGHBOUR_MILES } from '../../police-uk.js';
import { haversineMiles } from '../../local-data.js';
import { renderStationsSection } from '../../stations.js';
import { originNote, placeLabel } from '../../area-origin.js';

const crimes = (spec) => Object.entries(spec).flatMap(([category, n]) => Array.from({ length: n }, () => ({ category, month: '2026-09' })));
/** A fake API: last-updated 2026-09, and a crime list per month (or null to fail that month). */
const api = (perMonth, updated = '2026-09-01') => async (url) => {
  if (url.endsWith('/crime-last-updated')) return updated ? { date: updated } : null;
  const month = /date=(\d{4}-\d{2})/.exec(url)?.[1];
  return perMonth[month] === undefined ? null : perMonth[month];
};
const SIX = {
  '2026-04': crimes({ burglary: 10, 'violent-crime': 20 }), '2026-05': crimes({ burglary: 10, 'violent-crime': 30 }), '2026-06': crimes({ burglary: 20, 'violent-crime': 20 }),
  '2026-07': crimes({ 'violent-crime': 40, 'anti-social-behaviour': 10 }), '2026-08': crimes({ 'violent-crime': 30, 'anti-social-behaviour': 20 }), '2026-09': crimes({ 'violent-crime': 50, 'anti-social-behaviour': 10, burglary: 10 }),
};

describe('months', () => {
  test('monthsBefore crosses year ends', () => {
    expect(monthsBefore('2026-09', 0)).toBe('2026-09');
    expect(monthsBefore('2026-02', 3)).toBe('2025-11');
    expect(monthsBefore('2026-01', 1)).toBe('2025-12');
    expect(monthsBefore('2026-03', 12)).toBe('2025-03');
  });
  test('labels', () => { expect(monthLabel('2026-09')).toBe('Sep'); expect(monthLabel('2026-01', true)).toBe('Jan 2026'); });
});

describe('fetchCrimeSummary', () => {
  test('reads the latest available month and the five before it: seven requests, in parallel', async () => {
    const urls = [];
    const fetchJson = async (u) => { urls.push(u); return api(SIX)(u); };
    const c = await fetchCrimeSummary(51.5, -0.04, { fetchJson });
    expect(urls.slice(0, 7)).toHaveLength(7);
    expect(urls.slice(7).every(u => /api\.postcodes\.io/.test(u))).toBe(true);         // then the nearby-areas lookups (here the fake knows no homes nearby, so no crime requests follow)
    expect(urls[0]).toBe('https://data.police.uk/api/crime-last-updated');
    expect(urls.slice(1, 7).map(u => /date=(\d{4}-\d{2})/.exec(u)[1])).toEqual(['2026-09', '2026-08', '2026-07', '2026-06', '2026-05', '2026-04']);
    expect(urls[1]).toContain('lat=51.5&lng=-0.04');
    expect(c.latest).toBe('2026-09');
  });
  test('categories and the total cover the newest THREE months; monthly totals cover all six, oldest first', async () => {
    const c = await fetchCrimeSummary(51.5, -0.04, { fetchJson: api(SIX) });
    expect(c.monthsShown).toEqual(['2026-07', '2026-08', '2026-09']);
    expect(c.categories).toEqual({ 'violent-crime': 120, 'anti-social-behaviour': 40, burglary: 10 });
    expect(c.total).toBe(170);
    expect(c.months.map(m => [m.month, m.total])).toEqual([['2026-04', 30], ['2026-05', 40], ['2026-06', 40], ['2026-07', 50], ['2026-08', 50], ['2026-09', 70]]);
  });
  test('one month failing (an area over the API cap) is skipped: the newest months that answered are used, and the gap is recorded', async () => {
    const c = await fetchCrimeSummary(51.5, -0.04, { fetchJson: api({ ...SIX, '2026-09': undefined }) });
    expect(c.failedMonths).toEqual(['2026-09']);
    expect(c.monthsShown).toEqual(['2026-06', '2026-07', '2026-08']);
  });
  test('too few months answering → null (could not be retrieved), never a partial picture presented as complete', async () => {
    const fewer = { '2026-09': SIX['2026-09'], '2026-08': SIX['2026-08'] };
    expect(await fetchCrimeSummary(51.5, -0.04, { fetchJson: api(fewer) })).toBeNull();
  });
  test('no last-updated date → null', async () => { expect(await fetchCrimeSummary(51.5, -0.04, { fetchJson: api(SIX, null) })).toBeNull(); });
  test('every month answering with an empty list → status "empty" (an area with no records, or Scotland), distinct from null', async () => {
    const empty = Object.fromEntries(Object.keys(SIX).map(k => [k, []]));
    expect((await fetchCrimeSummary(51.5, -0.04, { fetchJson: api(empty) })).status).toBe('empty');
  });
});

describe('the section', () => {
  let c; beforeAll(async () => { c = await fetchCrimeSummary(51.5, -0.04, { fetchJson: api(SIX) }); });
  const body = () => renderCrimeSection(c, 'SE16 5LQ');

  test('a category table, biggest first, with a share and a total row', () => {
    const rows = body().split('\n').filter(l => l.startsWith('|'));
    expect(rows[0]).toBe('| Category | Crimes | Share |');
    expect(rows[2]).toBe('| Violence and sexual offences | 120 | 71% |');
    expect(rows[3]).toBe('| Anti-social behaviour | 40 | 24% |');
    expect(rows.at(-1)).toBe('| **All recorded crime** | **170** | 100% |');
  });
  test('says where and when', () => { expect(body()).toMatch(/^Crimes recorded by the police within about a mile of SE16 5LQ, Jul–Sep 2026 \(3 months\)\./); });
  test('month by month, with the change from the first to the last month', () => {
    expect(body()).toContain('Last 6 months, month by month: Apr 30 · May 40 · Jun 40 · Jul 50 · Aug 50 · Sep 70 (+133% from Apr to Sep).');
  });
  test('more than eight categories: the small ones are rolled into "All other categories"', () => {
    const many = { ...c, categories: Object.fromEntries(Object.keys(CATEGORY_LABELS).map((k, i) => [k, 100 - i])), total: 0 };
    many.total = Object.values(many.categories).reduce((a, b) => a + b, 0);
    const rows = renderCrimeSection(many).split('\n').filter(l => l.startsWith('| ') && !l.startsWith('| Category'));
    expect(rows).toHaveLength(8 + 1 + 1);                                         // top 8, rest, total
    expect(rows.some(l => l.startsWith('| All other categories'))).toBe(true);
  });
  test('an unknown category still gets a readable label', () => {
    const odd = { ...c, categories: { 'brand-new-crime': 5 }, total: 5 };
    expect(renderCrimeSection(odd)).toContain('| Brand new crime | 5 | 100% |');
  });
  test('HONEST about what the numbers are: counts not rates, busy areas, no per-head rate, anonymised, lag, coverage', () => {
    const t = body();
    for (const phrase of ['counts, not rates', 'busy, central or nightlife area', 'we have no per-head rate', 'nearest anonymised street point', 'two months behind', 'England, Wales and Northern Ireland']) expect(t).toContain(phrase);
  });
  test('null → "could not be retrieved" (and never reads as "no crime")', () => {
    const t = renderCrimeSection(null);
    expect(t).toMatch(/could not be retrieved/);
    expect(t).not.toMatch(/no crimes/i);
  });
  test('empty → says no records and mentions Scotland', async () => {
    const e = await fetchCrimeSummary(51.5, -0.04, { fetchJson: api(Object.fromEntries(Object.keys(SIX).map(k => [k, []]))) });
    expect(renderCrimeSection(e, 'EH1 1AA')).toMatch(/recorded no crimes within about a mile of EH1 1AA.*does not cover Scotland/);
  });
});

describe('what the model is told', () => {
  test('the facts, and an instruction not to call the area safe or unsafe or claim anything else', async () => {
    const c = await fetchCrimeSummary(51.5, -0.04, { fetchJson: api(SIX) });
    const t = crimeModelBlock(c);
    expect(t).toContain('170 crimes recorded within about a mile in 2026-07 to 2026-09');
    expect(t).toContain('Violence and sexual offences 71%');
    expect(t).toMatch(/COUNTS, not rates/);
    expect(t).toMatch(/do not call the area safe or unsafe on this alone, and make no other claim about crime/);
  });
  test('no data → told to make no claim at all', () => { expect(crimeModelBlock(null)).toMatch(/No crime data was retrieved\. Do not make any claim about crime or safety\./); });
});


describe('nearby areas: the same count around eight points two miles away', () => {
  test('eight points, clockwise from north, each two miles from the start', () => {
    const pts = neighbourPoints(51.5019, -0.0366);
    expect(pts.map(p => p.direction)).toEqual(['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']);
    for (const p of pts) expect(haversineMiles(51.5019, -0.0366, p.lat, p.lon)).toBeCloseTo(NEIGHBOUR_MILES, 1);
    expect(pts[0].lat).toBeGreaterThan(51.5019); expect(pts[0].lon).toBeCloseTo(-0.0366, 3);   // north: same longitude
    expect(pts[2].lon).toBeGreaterThan(-0.0366);                                              // east: larger longitude
  });

  // a fake world: postcodes.io says there are homes at every point except "south" (a river); the crime count depends on the point's latitude
  const world = ({ failCrimeFor = null } = {}) => async (url) => {
    if (url.includes('api.postcodes.io')) {
      const lat = Number(/lat=([\d.-]+)/.exec(url)[1]), lon = Number(/lon=([\d.-]+)/.exec(url)[1]);
      if (lat < 51.48) return { result: null };                                                   // nothing within 1 km: not a neighbourhood
      return { result: [{ postcode: 'XX1 1XX', admin_ward: `Ward ${lat.toFixed(2)}`, admin_district: 'Southwark' }] };
    }
    const lat = Number(/lat=([\d.-]+)/.exec(url)[1]);
    if (failCrimeFor && Math.abs(lat - failCrimeFor) < 0.001) return null;
    return Array.from({ length: Math.round((lat - 51.4) * 100) }, () => ({ category: 'burglary' }));
  };

  test('each area with homes is counted over the same months; a point with no homes nearby (river, sea, fields) is left out', async () => {
    const r = await fetchNearbyCrime(51.5019, -0.0366, ['2026-07', '2026-08', '2026-09'], { fetchJson: world() });
    expect(r.areas.length).toBeGreaterThanOrEqual(3);
    expect(r.areas.length).toBeLessThan(8);
    expect(r.areas.every(a => a.total > 0 && /^Ward .*, Southwark$/.test(a.name))).toBe(true);
    const north = r.areas.find(a => a.direction === 'north');
    expect(north.total).toBe(3 * Math.round((51.5308 - 51.4) * 100));                           // three months added up
  });
  test('a point where any month failed is dropped, not shown with a partial count', async () => {
    const all = await fetchNearbyCrime(51.5019, -0.0366, ['2026-08', '2026-09'], { fetchJson: world() });
    const north = neighbourPoints(51.5019, -0.0366)[0];
    const some = await fetchNearbyCrime(51.5019, -0.0366, ['2026-08', '2026-09'], { fetchJson: world({ failCrimeFor: north.lat }) });
    expect(all.areas.some(a => a.direction === 'north')).toBe(true);
    expect(some.areas.some(a => a.direction === 'north')).toBe(false);
  });
  test('fewer than three comparable areas → no comparison at all (null), not a table of one or two', async () => {
    let homes = 0;
    const lonely = async (url) => (url.includes('api.postcodes.io') ? (homes++ < 2 ? { result: [{ postcode: 'A', admin_ward: 'W' }] } : { result: null }) : [{ category: 'x' }]);
    expect(await fetchNearbyCrime(51.5019, -0.0366, ['2026-09'], { fetchJson: lonely })).toBeNull();
  });
  test('the comparison is attached to the crime summary, and a failing comparison never takes the section down', async () => {
    const both = async (u) => (u.includes('postcodes.io') ? world()(u) : api(SIX)(u));
    const c = await fetchCrimeSummary(51.5019, -0.0366, { fetchJson: both });
    expect(c.nearby.areas.length).toBeGreaterThanOrEqual(3);
    const broken = async (u) => { if (u.includes('postcodes.io')) throw new Error('boom'); return api(SIX)(u); };
    const d = await fetchCrimeSummary(51.5019, -0.0366, { fetchJson: broken });
    expect(d.status).toBe('ok'); expect(d.nearby).toBeNull();
  });

  const crime = { total: 1000, nearby: { areas: [
    { name: 'Centre, Town', direction: 'north', total: 3000 }, { name: 'Busy, Town', direction: 'east', total: 1800 }, { name: 'Mid, Town', direction: 'south', total: 1200 },
    { name: 'Calm, Town', direction: 'west', total: 800 }, { name: 'Quiet, Town', direction: 'north-west', total: 400 }, { name: 'Quietest, Town', direction: 'south-west', total: 300 },
  ] } };
  test('a short table: the busiest two, here (in bold), the quietest two, with the % difference, and a one-line verdict on rank', () => {
    const t = nearbyLines(crime, 'SE16 5LQ').join('\n');
    expect(t).toContain('3 of 6 nearby areas recorded more crime than here and 3 fewer');
    const rows = t.split('\n').filter(l => l.startsWith('| ') && !l.startsWith('| Area'));
    expect(rows.map(r => r.split('|')[1].trim())).toEqual(['Centre, Town (north)', 'Busy, Town (east)', '**Here (SE16 5LQ)**', 'Quiet, Town (north-west)', 'Quietest, Town (south-west)']);
    expect(rows[0]).toContain('| 3,000 | +200% |');
    expect(rows[4]).toContain('| 300 | -70% |');
    expect(rows[2]).toContain('| **1,000** | — |');
  });
  test('says that busy centres look busier and that this is position, not safety', () => {
    expect(nearbyLines(crime).join('\n')).toMatch(/Busy town and city centres always look busier.*not which area is safer/);
  });
  test('no comparison data → no lines (the rest of B2 is unchanged)', () => {
    expect(nearbyLines({ total: 5, nearby: null })).toEqual([]);
    expect(nearbyLines({ total: 5 })).toEqual([]);
  });
  test('with six or fewer areas in all, everything is shown (nothing to hide)', () => {
    const small = { total: 1000, nearby: { areas: crime.nearby.areas.slice(0, 3) } };
    expect(nearbyLines(small).filter(l => l.startsWith('| ') && !l.startsWith('| Area') && !l.startsWith('|---'))).toHaveLength(4);
  });
  test('the model is told where the area sits among its neighbours and may not call it safe', () => {
    const t = crimeModelBlock({ status: 'ok', total: 1000, monthsShown: ['2026-07', '2026-09'], categories: { burglary: 1000 }, nearby: crime.nearby });
    expect(t).toMatch(/3 of 6 recorded more crime than here; busiest Centre, Town 3000, quietest Quietest, Town 300/);
    expect(t).toMatch(/never that it is safe/);
  });
});

describe('where the distances are measured from', () => {
  test('a full postcode: "the postcode you gave"', () => {
    expect(originNote({ asked: 'SE16 5LQ', used: 'SE16 5LQ' })).toBe('Everything on this page is measured from the centre of SE16 5LQ, the postcode you gave.');
    expect(originNote({ asked: 'se165lq', used: 'SE16 5LQ' })).toMatch(/the postcode you gave/);
  });
  test('only an area: names the postcode picked, says it is the nearest to the middle, and that another street gives different results', () => {
    const t = originNote({ asked: 'SE16', used: 'SE16 5LQ' });
    expect(t).toContain('the centre of SE16 5LQ, the postcode nearest the middle of SE16');
    expect(t).toMatch(/Another street in SE16 will give different distances/);
    expect(t).toMatch(/ask with a full postcode/);
  });
  test('nothing resolved → no note', () => { expect(originNote({ asked: 'SE16', used: '' })).toBe(''); expect(originNote()).toBe(''); });
});

describe('how section intros name the starting point', () => {
  test('a postcode the reader gave is shown plain', () => {
    expect(placeLabel({ asked: 'SE16 5LQ', used: 'SE16 5LQ' })).toBe('SE16 5LQ');
    expect(placeLabel({ asked: 'se165lq', used: 'SE16 5LQ' })).toBe('SE16 5LQ');
  });
  test('a postcode WE picked for an area says so', () => {
    expect(placeLabel({ asked: 'SE16', used: 'SE16 2TU' })).toBe('SE16 2TU (approximate centre of SE16)');
    expect(placeLabel({ asked: 'se16', used: 'se16 2tu' })).toBe('SE16 2TU (approximate centre of SE16)');
  });
  test('nothing resolved → empty', () => { expect(placeLabel({ asked: 'SE16', used: '' })).toBe(''); expect(placeLabel()).toBe(''); });
  test('B4 and B2 intros carry the label; the comparison table still says "Here (SE16 2TU)" with the bare postcode', async () => {
    const label = placeLabel({ asked: 'SE16', used: 'SE16 2TU' });
    const b4 = renderStationsSection({ rows: [{ id: 'a', name: 'Canada Water', mode: 'rail', straightMi: 0.2, walk: { miles: 0.2, minutes: 5 }, detour: false }], walkingAvailable: true }, label);
    expect(b4).toContain('The nearest rail, Tube, DLR and tram stations to SE16 2TU (approximate centre of SE16), by walking time');
    const c = { status: 'ok', latest: '2026-09', months: [{ month: '2026-09', total: 50 }], categories: { burglary: 50 }, total: 50, monthsShown: ['2026-07', '2026-09'], nearby: { areas: [{ name: 'A', direction: 'north', total: 80 }, { name: 'B', direction: 'east', total: 40 }, { name: 'C', direction: 'south', total: 30 }] } };
    const b2 = renderCrimeSection(c, label);
    expect(b2).toContain('within about a mile of SE16 2TU (approximate centre of SE16), ');
    expect(b2).toContain('**Here (SE16 2TU)**');
    expect(b2).not.toContain('Here (SE16 2TU (approximate');
  });
});
