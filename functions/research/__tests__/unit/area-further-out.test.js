// A phase with no state school within a mile (often secondary) is looked for further out: straight-line, nearest first, rated from those schools but never
// above Good (they need a bus or a bike), and "Not rated" (never Weak) when none is found or the search was not made.
import { assessArea, areaScorecard, realityCheck, renderAreaSchools, areaSchoolsModelBlock, missingPhases, nearestOfPhases, FURTHER_MILES, FURTHER_MAX } from '../../area-schools.js';
import { areaVerdict } from '../../verdict.js';

const row = (name, group, o = {}) => ({ urn: name, name, group, label: group, ages: group === 'primary' ? '3–11' : '11–18', restrictions: [], walk: { miles: 0.4, minutes: 8 }, straightMi: 0.4, detour: false,
  ofsted: { basis: 'overall', band: 'good', text: 'Good (March 2025)' }, bands: { overall: 'good', inspection: 'good', results: 'good', basis: 'both' }, ...o });
const primaries = [1, 2, 3].map(i => row(`Primary ${i}`, 'primary'));
const far = (name, overall, o = {}) => row(name, 'secondary', { walk: null, straightMi: 1.6, bands: { overall, inspection: overall, results: overall, basis: 'both' }, ...o });

describe('missingPhases and nearestOfPhases', () => {
  test('which phases have no state school in the main table (independent and special schools do not count)', () => {
    expect(missingPhases(primaries)).toEqual(['secondary']);
    expect(missingPhases([row('S', 'secondary')])).toEqual(['primary']);
    expect(missingPhases([row('A', 'all-through')])).toEqual([]);
    expect(missingPhases([row('I', 'independent'), row('X', 'special')])).toEqual(['primary', 'secondary']);
    expect(missingPhases([])).toEqual(['primary', 'secondary']);
  });
  const g = (urn, d, o = {}) => ({ urn, EstablishmentName: `School ${urn}`, distanceMiles: d, 'TypeOfEstablishment (name)': 'Academy converter', 'PhaseOfEducation (name)': 'Secondary', StatutoryLowAge: 11, StatutoryHighAge: 18, ...o });
  test('the nearest FURTHER_MAX of the missing phase, nearest first, each once, skipping schools already in the table', () => {
    const cands = [...[1, 2, 3, 4, 5, 6, 7].map(i => g(`s${i}`, 3 - i * 0.2)), g('p1', 0.1, { 'PhaseOfEducation (name)': 'Primary', StatutoryHighAge: 11, StatutoryLowAge: 3 }), g('ind', 0.2, { 'TypeOfEstablishment (name)': 'Other independent school' })];
    const out = nearestOfPhases(cands, ['secondary'], [{ urn: 's7' }]);
    expect(out).toHaveLength(FURTHER_MAX);
    expect(out.map(c => c.urn)).toEqual(['s6', 's5', 's4', 's3', 's2']);                // s7 is already in the table; p1 and ind are not secondary state schools
    expect(out.every((c, i) => i === 0 || out[i - 1].distanceMiles <= c.distanceMiles)).toBe(true);
  });
  test('an all-through school serves both phases and is listed once', () => {
    const at = g('at', 1.5, { 'PhaseOfEducation (name)': 'All-through', StatutoryLowAge: 4 });
    expect(nearestOfPhases([at], ['primary', 'secondary'])).toHaveLength(1);
  });
  test('the search distance is the one the notes say', () => { expect(FURTHER_MILES).toBe(3); });
});

describe('assessArea with a missing phase', () => {
  test('not searched: the missing phase is NOT RATED (never Weak) and the wording is the plain one', () => {
    const a = assessArea(primaries);
    expect(a.secondary.rating).toBe('unknown');
    expect(a.access).toBe('unknown');
    const card = areaScorecard(a);
    expect(card.find(x => x.dimension === 'State secondary depth')).toMatchObject({ rating: 'unknown', note: 'No state secondary school within a mile.' });
    expect(card.find(x => x.dimension === 'Access realism (secondary)').rating).toBe('unknown');
    expect(realityCheck(a)).toContain('There is no state secondary school within a mile.');
  });

  test('searched, nothing found: Not rated, and the note says the search was made', () => {
    const a = assessArea(primaries, []);
    expect(a.secondary.rating).toBe('unknown');
    expect(areaScorecard(a).find(x => x.dimension === 'State secondary depth').note).toMatch(/none found within 3 miles: this is not rated/);
    expect(realityCheck(a)).toMatch(/None was found within 3 miles either/);
  });

  test('searched, found: the phase is rated from what was found, capped at Good, with the distance and the travel caveat in the note', () => {
    const a = assessArea(primaries, [far('A', 'strong'), far('B', 'good'), far('C', 'strong'), far('D', 'weak')]);
    expect(a.secondary.furtherOut.open.map(r => r.name)).toEqual(['A', 'B', 'C']);       // three open Strong/Good: byDepth says strong ...
    expect(a.secondary.rating).toBe('good');                                              // ... but never above Good, because none is within walking reach
    const note = areaScorecard(a).find(x => x.dimension === 'State secondary depth').note;
    expect(note).toMatch(/Within 3 miles \(straight-line distances; getting there takes a bus or a bike\): 3 of 4 are Strong or Good/);
    expect(note).toMatch(/never above Good/);
    expect(realityCheck(a)).toMatch(/Within 3 miles \(straight-line distances, so a bus or a bike\), 3 of 4/);
  });
  test('faith or selective schools further out are not counted as open, and the access row follows them', () => {
    const a = assessArea(primaries, [far('A', 'strong', { restrictions: ['faith'] }), far('B', 'strong')]);
    expect(a.secondary.furtherOut.open.map(r => r.name)).toEqual(['B']);
    expect(a.access).toBe('mixed');                                                       // 1 of 2 Strong or Good further-out schools is open (50%)
  });
  test('a phase that has schools within a mile ignores the further-out list entirely', () => {
    const a = assessArea([...primaries, row('Sec', 'secondary')], [far('A', 'strong')]);
    expect(a.secondary.rating).toBe(assessArea([...primaries, row('Sec', 'secondary')]).secondary.rating);
  });
});

describe('the verdict for an area with a missing phase', () => {
  test('primary only, secondary found further out: the headline says so and the colour comes from the phases that can be rated', () => {
    const v = areaVerdict(assessArea(primaries, [far('A', 'strong'), far('B', 'weak')]), 'q');
    expect(v.headline).toBe('3 well-rated state primaries within a mile, and no state secondary within a mile (1 of 2 within 3 miles are well-rated and open to any child)');
    expect(v.tone).toBe('mixed');                                                         // primary good; only ONE open Strong/Good secondary further out = Mixed depth, and nothing is weak
  });
  test('searched and none found: the headline says so; the colour is from the primaries alone', () => {
    const v = areaVerdict(assessArea(primaries, []), 'q');
    expect(v.headline).toBe('3 well-rated state primaries within a mile, and no state secondary within 3 miles');
    expect(v.tone).toBe('good');
  });
  test('not searched (switched off): the plain headline, as before', () => {
    expect(areaVerdict(assessArea(primaries), 'q').headline).toBe('3 well-rated state primaries within a mile, and no state secondary within a mile');
  });
  test('no state school at all: no colour verdict, and the words say so', () => {
    const v = areaVerdict(assessArea([row('Ind', 'independent')], []), 'q');
    expect(v.tone).toBe('neutral');
    expect(v.headline).toMatch(/^No state primary or secondary school within a mile \(none found within 3 miles either\)/);
    expect(v.reason).toMatch(/No state school was found within a mile/);
  });
  test('a secondary-only area says there is no primary within a mile', () => {
    const v = areaVerdict(assessArea([row('Sec', 'secondary')], []), 'q');
    expect(v.headline).toMatch(/^No state primary within 3 miles/);
  });
});

describe('the A2 table lists the further-out schools in their own table, with the same bands', () => {
  const rows = primaries;
  const further = [far('Cheam High', 'strong', { straightMi: 1.21 })];
  const text = renderAreaSchools(rows, { where: 'KT4 8PG', walkingAvailable: true, further }).body;
  test('heading, the plain explanation and a straight-line distance column', () => {
    expect(text).toContain('**Nearest state secondary schools, 1 to 3 miles away**');
    expect(text).toMatch(/Distances are straight-line, not walking routes: the real journey is longer and takes a bus or a bike/);
    expect(text).toContain('| School | Phase · ages | Distance | Inspection | Results | Overall |');
    expect(text).toContain('| **Cheam High** | secondary · 11–18 | 1.21 mi (straight line) | Good (March 2025) |');
  });
  test('no further-out schools: no second table', () => {
    expect(renderAreaSchools(rows, { where: 'KT4 8PG', walkingAvailable: true }).body).not.toContain('miles away');
  });
  test('the model sees them as a separate block, and the assessment it is told includes them', () => {
    const block = areaSchoolsModelBlock(rows, 'KT4 8PG', { KS2: { PTRWM_EXP: 62 }, KS4: { ATT8SCR: 46.1 }, KS5: { AVG_PTS: 36.1 } }, further);
    expect(block).toMatch(/## Nearest state schools of a phase with none within a mile \(1 to 3 miles, straight-line; need a bus or a bike; also shown in A2\)\n- Cheam High/);
    expect(block).toMatch(/State secondary depth: (GOOD|MIXED)\. No state secondary school within a mile\. Within 3 miles/);
  });
});
