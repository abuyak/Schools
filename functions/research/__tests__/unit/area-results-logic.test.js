// THE shared rule for the area table's traffic lights: each results measure is banded against England, a school's results band is the average of the
// measures for the key stages it TEACHES, and its overall band is the average of the inspection band and the results band.
import { bandPrimaryResults, bandSecondaryResults, bandAlevelResults, overallBand, buildAreaSchoolRows } from '../../area-schools.js';

process.env.ROUTER_MIN_GAP_MS = '0';
process.env.ROUTER_BACKOFF_MS = '0';

describe('every measure is banded against England with the same four bands', () => {
  test.each([[75, 'strong'], [72, 'strong'], [62, 'good'], [55, 'mixed'], [40, 'weak']])('primary RWM %s%% (England 62) -> %s', (v, b) => expect(bandPrimaryResults(v, 62)).toBe(b));
  test.each([[52, 'strong'], [46.1, 'good'], [43, 'mixed'], [35, 'weak']])('Attainment 8 %s (England 46.1) -> %s', (v, b) => expect(bandSecondaryResults(v, 46.1)).toBe(b));
  test.each([[48.9, 'strong'], [41.1, 'strong'], [38, 'good'], [36.1, 'good'], [32, 'mixed'], [25, 'weak'], [null, null]])('A-level %s points (England 36.1; five points is half a grade) -> %s', (v, b) => expect(bandAlevelResults(v, 36.1)).toBe(b));
  test('no England figure, no band', () => { expect(bandAlevelResults(40, undefined)).toBeNull(); });
});

describe('the results band is the average of the measures this school has', () => {
  const national = { KS2: { PTRWM_EXP: 62 }, KS4: { ATT8SCR: 46.1 }, KS5: { AVG_PTS: 36.1 } };
  const school = (o) => ({ urn: 1, EstablishmentName: 'S', 'TypeOfEstablishment (name)': 'Academy converter', 'PhaseOfEducation (name)': 'Secondary', StatutoryLowAge: 11, StatutoryHighAge: 18, distanceMiles: 0.3, ...o });
  const run = async (sch) => {
    const { rows } = await buildAreaSchoolRows({ origin: { lat: 51.5, lon: -0.1 }, schools: [sch], walking: { map: null }, deps: { fetchJson: async () => ({ results: [] }), getOfsted: async () => ({ pageOverall: 'Good', pageDate: '1 March 2025' }), national, log: () => {}, now: Date.parse('2026-12-01') } });
    return rows[0];
  };

  test('the average and the overall follow the stated rule (overallBand over the measures, then over inspection and results)', () => {
    // 11-18 school: Attainment 8 strong (3) and A-level weak (0) -> results 1.5 -> rounds to good; inspection mixed (1) -> overall (2 + 1) / 2 = 1.5 -> good
    const results = overallBand(['strong', 'weak']);
    expect(results).toBe('good');
    expect(overallBand(['mixed', results])).toBe('good');
    // 4-18 all-through: three measures
    expect(overallBand(['strong', 'good', 'weak'])).toBe('good');
  });
  test('a school with no results measure is banded on its inspection alone, and says so', async () => {
    const r = await run(school({ StatutoryHighAge: 16 }));
    expect(r.bands.results).toBeNull();
    expect(r.bands.inspection).toBe('good');
    expect(r.bands.overall).toBe('good');
    expect(r.bands.basis).toBe('inspection only');
  });
});
