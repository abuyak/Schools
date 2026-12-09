// Independent schools in the Branch 3 area table (A2): banded like any other school, by the SAME rule (the ISI or Ofsted inspection, and A-level results where the
// school goes to 18), but never GCSE (IGCSEs make the DfE figure meaningless) and never counted in the state-school area assessment.
import { buildAreaSchoolRows, renderAreaSchools, areaSchoolsModelBlock, assessArea, bandIsi, isBanded } from '../../area-schools.js';

process.env.ROUTER_MIN_GAP_MS = '0';
process.env.ROUTER_BACKOFF_MS = '0';

const indep = (o) => ({ urn: 100065, EstablishmentName: 'Example Independent School', 'TypeOfEstablishment (name)': 'Other independent school', 'PhaseOfEducation (name)': 'Not applicable',
  StatutoryLowAge: 4, StatutoryHighAge: 18, NumberOfPupils: 800, 'Gender (name)': 'Mixed', Postcode: 'NW3 6XH', distanceMiles: 0.5, ...o });
const national = { KS2: { PTRWM_EXP: 62 }, KS4: { ATT8SCR: 46.1 }, KS5: { AVG_PTS: 36.1 } };
const walking = { map: new Map(), reason: undefined };
const baseDeps = (extra = {}) => ({ fetchJson: async () => ({ results: [] }), getOfsted: async () => null, national, log: () => {}, now: Date.parse('2026-12-01'), ...extra });
const ISI = { text: 'ISI: Excellent (November 2021)', url: 'https://reports.isi.net/ucs.pdf', academic: 'Excellent', personal: 'Excellent', compliance: false, stale: false };
const run = (school, deps) => buildAreaSchoolRows({ origin: { lat: 51.5, lon: -0.17 }, schools: [school], walking, deps: baseDeps(deps) }).then(r => r.rows[0]);

describe('ISI judgments map onto the four bands', () => {
  test.each([['Excellent', 'strong'], ['Good', 'good'], ['Sound', 'mixed'], ['Unsatisfactory', 'weak'], ['excellent ', 'strong'], [null, null], ['Met', null]])('%s -> %s', (j, b) => expect(bandIsi(j)).toBe(b));
});

describe('buildAreaSchoolRows: independent schools', () => {
  test('an ISI school is banded on its ISI result (the academic judgment), is NOT asked of Ofsted, and is still not a state school', async () => {
    const asked = [];
    const r = await run(indep(), { isiLookup: () => ISI, getOfsted: async (u) => { asked.push(u); return null; } });
    expect(r.group).toBe('independent');
    expect(isBanded(r)).toBe(true);
    expect(r.independent).toBe(true);
    expect(r.ofsted.text).toBe('ISI: Excellent (November 2021) · [report](https://reports.isi.net/ucs.pdf)');      // ISI_REPORT_LINKS (isi-lookup.js) is on while ISI's reports load
    expect(r.bands.inspection).toBe('strong');
    expect(r.bands.overall).toBe('strong');                                              // inspection only: no A-level results yet
    expect(r.bands.basis).toBe('inspection only');
    expect(asked).toEqual([]);
  });

  test('an old ISI report (over six years) or a compliance-only one is shown but NOT banded', async () => {
    const stale = await run(indep(), { isiLookup: () => ({ ...ISI, stale: true, text: 'ISI: Excellent (November 2016, out of date)' }) });
    expect(stale.bands.inspection).toBeNull();
    expect(stale.ofsted.basis).toBe('stale');
    const compliance = await run(indep(), { isiLookup: () => ({ ...ISI, compliance: true, academic: null, personal: null, text: 'ISI compliance inspection (November 2024), no graded judgment' }) });
    expect(compliance.bands.inspection).toBeNull();
    expect(compliance.bands.overall).toBeNull();
  });

  test('a school ISI does not cover falls back to Ofsted, banded as for a state school', async () => {
    const r = await run(indep({ StatutoryHighAge: 11 }), { isiLookup: () => null, getOfsted: async () => ({ pageOverall: 'Good', pageDate: 'January 2024' }) });
    expect(r.ofsted.text).toMatch(/Good/);
    expect(r.bands.inspection).toBe('good');
  });

  test('A-level is looked up only when the school goes to 18; GCSE and KS2 are NEVER looked up for an independent school', async () => {
    const asked = [];
    const fetchJson = async (u) => { asked.push(u); return { results: [] }; };
    for (const [urn, hi] of [[1, 11], [2, 16], [3, 18]]) {
      asked.length = 0;
      await run(indep({ urn, StatutoryHighAge: hi }), { fetchJson });
      expect(asked).toHaveLength(hi >= 18 ? 1 : 0);
    }
  });

  test('a lookup that throws never loses the school', async () => {
    const r = await run(indep(), { isiLookup: () => { throw new Error('boom'); }, getOfsted: async () => { throw new Error('boom'); }, fetchJson: async () => { throw new Error('boom'); } });
    expect(r.name).toBe('Example Independent School');
    expect(r.bands.overall).toBeNull();
  });
});

describe('the A2 table for independent schools', () => {
  const row = (o = {}) => ({ urn: '1', name: 'Example Independent School', group: 'independent', independent: true, label: 'Independent', ages: '4–18', roll: 800, restrictions: [], straightMi: 0.5, walk: { miles: 0.6, minutes: 12 }, detour: false,
    ofsted: { band: 'strong', text: 'ISI: Excellent (November 2021) · [report](https://reports.isi.net/ucs.pdf)', basis: 'overall' }, ks5: { alevelGrade: 'A', alevelPts: 48.9 }, bands: { inspection: 'strong', ks5: 'strong', results: 'strong', overall: 'strong', basis: 'both' }, ...o });
  const table = (r) => renderAreaSchools([r], { where: 'NW3 6XH', walkingAvailable: true }).body;
  const cells = (r) => table(r).split('\n').find(l => l.startsWith('| **Example')).split('|').map(c => c.trim());

  test('inspection (with the report link), the A-level result with its band, and an Overall band are shown', () => {
    const c = cells(row());
    expect(c[4]).toBe('ISI: Excellent (November 2021) · [report](https://reports.isi.net/ucs.pdf)');
    expect(c[5]).toBe('Strong (A-level average grade A)');
    expect(c[6]).toBe('Strong');
  });
  test('a school with an inspection and no A-level result says so; the overall rests on the inspection alone', () => {
    const c = cells(row({ ks5: {}, bands: { inspection: 'good', results: null, overall: 'good', basis: 'inspection only' } }));
    expect(c[5]).toBe('no published A-level results');
    expect(c[6]).toBe('Good (inspection only)');
  });
  test('a prep school (stops before 18) has no results cell, and a failed lookup is "—"', () => {
    expect(cells(row({ ages: '4–11', ks5: null }))[5]).toBe('—');
    expect(cells(row({ ks5: { failed: true } }))[5]).toBe('—');
  });
  test('a GCSE figure is never printed for an independent school', () => {
    expect(cells(row({ ks4: { att8: 15.9 } }))[5]).not.toMatch(/Attainment 8|GCSE/);
  });
  test('the notes explain the ISI mapping, the IGCSE reason and that most ISI schools are Excellent', () => {
    const t = table(row());
    expect(t).toMatch(/Excellent = Strong, Good = Good, Sound = Mixed, Unsatisfactory = Weak/);
    expect(t).toMatch(/Independent schools are banded on A-level only: most sit IGCSEs/);
    expect(t).toMatch(/three in four ISI schools are rated Excellent/);
  });
  test('the model sees the same facts, without the link', () => {
    const block = areaSchoolsModelBlock([row()], 'NW3 6XH', national);
    expect(block).toContain('Inspection: ISI: Excellent (November 2021)');
    expect(block).toContain('A-level average grade A (48.9 points; England 36.1)');
    expect(block).toContain('overall band: strong');
    expect(block).not.toContain('reports.isi.net');
  });
  test('independents are counted in "private options" but NOT in the state-school assessment', () => {
    const a = assessArea([row()]);
    expect(a.independents).toHaveLength(1);
    expect(a.stateCount).toBe(0);
    expect(a.primary.all).toHaveLength(0);
  });
});
