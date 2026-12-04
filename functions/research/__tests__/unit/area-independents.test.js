// Independent schools in the Branch 3 area table (A2): listed, never scored, but with the public facts we have (ISI or Ofsted result, DfE GCSE and A-level headlines).
import { buildAreaSchoolRows, renderAreaSchools, areaSchoolsModelBlock, assessArea } from '../../area-schools.js';

process.env.ROUTER_MIN_GAP_MS = '0';
process.env.ROUTER_BACKOFF_MS = '0';

const indep = (o) => ({ urn: 100065, EstablishmentName: 'Example Independent School', 'TypeOfEstablishment (name)': 'Other independent school', 'PhaseOfEducation (name)': 'Not applicable',
  StatutoryLowAge: 4, StatutoryHighAge: 18, NumberOfPupils: 800, 'Gender (name)': 'Mixed', Postcode: 'NW3 6XH', distanceMiles: 0.5, ...o });
const national = { KS2: { PTRWM_EXP: 62 }, KS4: { ATT8SCR: 46.1 } };
const walking = { map: new Map(), reason: undefined };
const baseDeps = (extra = {}) => ({ fetchJson: async () => ({ results: [] }), getOfsted: async () => null, national, log: () => {}, now: Date.parse('2026-12-01'), ...extra });
const ISI = { text: 'ISI: Excellent (November 2021)', url: 'https://reports.isi.net/ucs.pdf' };

describe('buildAreaSchoolRows: independent schools', () => {
  test('an ISI school gets its inspection result and link and is NOT asked of Ofsted; it stays unscored', async () => {
    const asked = [];
    const { rows } = await buildAreaSchoolRows({ origin: { lat: 51.5, lon: -0.17 }, schools: [indep()], walking, deps: baseDeps({ isiLookup: () => ISI, getOfsted: async (u) => { asked.push(u); return null; } }) });
    expect(rows[0].group).toBe('independent');
    expect(rows[0].ind.isi).toEqual(ISI);
    expect(asked).toEqual([]);
    expect(rows[0].bands).toEqual({});                                                  // never banded
  });

  test('a school ISI does not cover falls back to Ofsted', async () => {
    const { rows } = await buildAreaSchoolRows({ origin: { lat: 51.5, lon: -0.17 }, schools: [indep({ StatutoryHighAge: 11 })], walking,
      deps: baseDeps({ isiLookup: () => null, getOfsted: async () => ({ pageOverall: 'Good', pageDate: 'January 2024' }) }) });
    expect(rows[0].ind.isi).toBeNull();
    expect(rows[0].ind.ofsted?.text).toMatch(/Good/);
  });

  test('GCSE results are asked for only when the school goes to 16, A-level only when it goes to 18', async () => {
    const asked = [];
    const fetchJson = async (u) => { asked.push(u); return { results: [] }; };
    await buildAreaSchoolRows({ origin: { lat: 51.5, lon: -0.17 }, schools: [indep({ urn: 1, StatutoryHighAge: 11 })], walking, deps: baseDeps({ fetchJson }) });
    expect(asked).toEqual([]);                                                          // a prep school: no results lookup at all
    await buildAreaSchoolRows({ origin: { lat: 51.5, lon: -0.17 }, schools: [indep({ urn: 2, StatutoryHighAge: 16 })], walking, deps: baseDeps({ fetchJson }) });
    expect(asked).toHaveLength(1);                                                      // KS4 only
    asked.length = 0;
    await buildAreaSchoolRows({ origin: { lat: 51.5, lon: -0.17 }, schools: [indep({ urn: 3, StatutoryHighAge: 18 })], walking, deps: baseDeps({ fetchJson }) });
    expect(asked).toHaveLength(2);                                                      // KS4 and KS5
  });

  test('a lookup that throws never loses the school', async () => {
    const { rows } = await buildAreaSchoolRows({ origin: { lat: 51.5, lon: -0.17 }, schools: [indep()], walking,
      deps: baseDeps({ isiLookup: () => { throw new Error('boom'); }, getOfsted: async () => { throw new Error('boom'); }, fetchJson: async () => { throw new Error('boom'); } }) });
    expect(rows).toHaveLength(1);
    expect(rows[0].ind.isi).toBeNull();
  });
});

describe('the A2 table for independent schools', () => {
  const row = (ind, o = {}) => ({ urn: '1', name: 'Example Independent School', group: 'independent', label: 'Independent', ages: '4–18', roll: 800, restrictions: [], straightMi: 0.5, walk: { miles: 0.6, minutes: 12 }, detour: false, bands: {}, ind, ...o });
  const table = (r) => renderAreaSchools([r], { where: 'NW3 6XH', walkingAvailable: true }).body;
  const cells = (r) => table(r).split('\n').find(l => l.startsWith('| **Example')).split('|').map(c => c.trim());

  test('inspection (with the report link) and results are shown as plain facts; the overall stays "not scored"', () => {
    const c = cells(row({ isi, ks4: { att8: 71.2 }, ks5: { alevelGrade: 'A', alevelPts: 48.9 }, hi: 18 }));
    expect(c[4]).toBe('ISI: Excellent (November 2021) · [report](https://reports.isi.net/ucs.pdf)');
    expect(c[5]).toBe('GCSE: Attainment 8 71.2 · A-level: average grade A');
    expect(c[6]).toBe('not scored');
  });
  test('Ofsted for a school ISI does not cover; "—" when there is nothing', () => {
    expect(cells(row({ isi: null, ofsted: { text: 'Good (January 2024)' }, ks4: {}, ks5: {}, hi: 11 }))[4]).toBe('Ofsted: Good (January 2024)');
    expect(cells(row({ isi: null, ofsted: null, ks4: {}, ks5: {}, hi: 11 }))[4]).toBe('—');
  });
  test('results: "no published results" for a school that goes to 16 or more and has none; "—" for a prep school or a failed lookup', () => {
    expect(cells(row({ isi: null, ks4: {}, ks5: {}, hi: 18 }))[5]).toBe('no published results');
    expect(cells(row({ isi: null, ks4: null, ks5: null, hi: 11 }))[5]).toBe('—');
    expect(cells(row({ isi: null, ks4: { failed: true }, ks5: null, hi: 16 }))[5]).toBe('—');
  });
  test('the notes say these are facts, not bands, and why the GCSE figure can understate', () => {
    const t = table(row({ isi: null, ks4: {}, ks5: {}, hi: 18 }));
    expect(t).toMatch(/Independent schools\*\* show their ISI or Ofsted inspection result/);
    expect(t).toMatch(/leave out IGCSEs/);
    expect(t).toMatch(/three in four ISI-inspected schools are rated Excellent/);
  });
  test('the model sees the same facts, without the link, and still "not scored"', () => {
    const block = areaSchoolsModelBlock([row({ isi, ks4: { att8: 71.2 }, ks5: null, hi: 16 })], 'NW3 6XH', national);
    expect(block).toContain('not scored | inspection: ISI: Excellent (November 2021) | results: GCSE: Attainment 8 71.2');
    expect(block).not.toContain('reports.isi.net');
  });
  test('independents are still counted for the area scorecard exactly as before', () => {
    expect(assessArea([row({ isi, ks4: {}, ks5: {}, hi: 18 })]).independents).toHaveLength(1);
  });
});
const isi = ISI;
