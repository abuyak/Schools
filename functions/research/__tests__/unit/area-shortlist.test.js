/**
 * A3 "Where to look first": the shortlist is chosen by rule, from the A2 rows, with no model. Fixtures follow the live Belsize Park table
 * (NW3 4QS) that showed the old model-written grid listing six schools, changing a band and flagging a Strong girls-only school red.
 */
import { chooseShortlist, renderShortlist, shortlistModelBlock, watchOut, SHORTLIST_PER_PHASE, SHORTLIST_INDEPENDENT_MAX } from '../../area-schools.js';

const row = (o) => ({
  urn: o.name, name: o.name, group: o.group ?? 'primary', label: ({ primary: 'Primary', secondary: 'Secondary', independent: 'Independent', 'all-through': 'All-through' })[o.group ?? 'primary'],
  ages: o.ages ?? '4–11', roll: o.roll ?? 300, restrictions: o.restrictions ?? [], straightMi: o.min / 22, walk: { miles: o.min / 22, minutes: o.min }, detour: !!o.detour,
  independent: o.group === 'independent', ks2: o.rwm != null ? { rwm: o.rwm } : null, ks4: o.att8 != null ? { att8: o.att8 } : null,
  bands: { inspection: o.insp ?? null, results: o.res ?? null, overall: o.overall, basis: o.basis ?? (o.insp && o.res ? 'both' : o.insp ? 'inspection only' : 'results only') },
  ofsted: { text: 'x', basis: 'overall' },
});

const belsize = [
  row({ name: 'Rosary Catholic Primary', min: 5, rwm: 73, res: 'strong', overall: 'strong', restrictions: ['faith'] }),
  row({ name: "Fitzjohn's Primary", min: 10, rwm: 81, res: 'strong', overall: 'strong' }),                       // inspection out of date: results only
  row({ name: 'Fleet Primary', min: 12, rwm: 70, res: 'good', overall: 'good' }),
  row({ name: 'Holy Trinity CofE Primary', min: 14, rwm: 85, insp: 'strong', res: 'strong', overall: 'strong', restrictions: ['faith'] }),
  row({ name: 'Hampstead Parochial CofE Primary', min: 15, rwm: 85, insp: 'good', res: 'strong', overall: 'strong', restrictions: ['faith'] }),
  row({ name: "St Paul's CofE Primary", min: 17, rwm: 90, res: 'strong', overall: 'strong', restrictions: ['faith'] }),
  row({ name: 'New End Primary', min: 19, rwm: 83, insp: 'good', res: 'strong', overall: 'strong' }),
  row({ name: 'Gospel Oak Primary', min: 20, rwm: 68, res: 'good', overall: 'good' }),
  row({ name: 'Christ Church Primary', min: 21, rwm: 88, insp: 'strong', res: 'strong', overall: 'strong' }),
  row({ name: 'Rhyl Community Primary', min: 22, rwm: 67, insp: 'strong', res: 'good', overall: 'strong' }),
  row({ name: 'Heath School', group: 'secondary', ages: '11–16', roll: 31, min: 12, insp: 'good', overall: 'good' }),
  row({ name: 'The UCL Academy', group: 'secondary', ages: '11–18', roll: 1015, min: 18, att8: 45.9, insp: 'good', res: 'mixed', overall: 'good' }),
  row({ name: 'Haverstock School', group: 'secondary', ages: '11–18', min: 18, att8: 41.5, res: 'mixed', overall: 'mixed' }),     // Mixed overall: not on the list
  row({ name: 'Harris Academy St John\'s Wood', group: 'secondary', ages: '11–18', min: 26, att8: 51, insp: 'good', res: 'mixed', overall: 'good' }),   // 26 minutes: beyond the walk
  row({ name: 'William Ellis School', group: 'secondary', ages: '11–18', min: 27, att8: 48.2, insp: 'good', res: 'mixed', overall: 'good', restrictions: ['boys only'] }),
  row({ name: 'South Hampstead High School', group: 'independent', ages: '4–19', min: 12, insp: 'strong', res: 'strong', overall: 'strong', restrictions: ['girls only', 'selective'] }),
  row({ name: 'University College School', group: 'independent', ages: '4–18', min: 18, insp: 'strong', res: 'strong', overall: 'strong' }),
  row({ name: 'Maria Montessori', group: 'independent', ages: '3–16', min: 5, insp: 'good', overall: 'good' }),
  row({ name: 'LSI Independent College', group: 'independent', ages: '15–19', min: 9, insp: 'good', res: 'weak', overall: 'mixed' }),             // Mixed overall: not on the list
];
const names = (l) => l.map(r => r.name);

describe('chooseShortlist: the rules', () => {
  const sl = chooseShortlist(belsize);

  test('state schools open to any child: per phase, Overall band then results then walk, at most three', () => {
    expect(names(sl.open.filter(r => r.group === 'primary'))).toEqual(['Christ Church Primary', 'New End Primary', "Fitzjohn's Primary"]);   // Strong, by 88, 83, 81
    expect(names(sl.open.filter(r => r.group === 'secondary'))).toEqual(['The UCL Academy', 'Heath School']);                               // Good; 45.9 beats "no results yet"
    expect(sl.open.filter(r => r.group === 'primary')).toHaveLength(SHORTLIST_PER_PHASE);
  });
  test('a school with entry criteria is never in the open list, and is shown in its own', () => {
    for (const r of sl.open) expect(r.restrictions).toEqual([]);
    expect(names(sl.restricted.filter(r => r.group === 'primary'))).toEqual(["St Paul's CofE Primary", 'Holy Trinity CofE Primary', 'Hampstead Parochial CofE Primary']);   // 90, 85, 85 (the Rosary at 73 is cut by the cap of three)
  });
  test('Mixed or Weak overall, and anything beyond the 25-minute walk, is not a candidate', () => {
    const all = [...sl.open, ...sl.restricted, ...sl.independent].map(r => r.name);
    for (const out of ['Haverstock School', "Harris Academy St John's Wood", 'William Ellis School', 'LSI Independent College']) expect(all).not.toContain(out);
  });
  test('independent schools are their own list, ordered by band then walk, never mixed into the state lists', () => {
    expect(names(sl.independent)).toEqual(['South Hampstead High School', 'University College School', 'Maria Montessori']);
    expect(sl.independent.length).toBeLessThanOrEqual(SHORTLIST_INDEPENDENT_MAX);
    for (const r of [...sl.open, ...sl.restricted]) expect(r.group).not.toBe('independent');
  });
  test('a phase with state schools but none that qualify is said to be so; a phase with no school at all is said to be absent', () => {
    const none = chooseShortlist([row({ name: 'P', min: 5, rwm: 50, res: 'weak', overall: 'weak' }), row({ name: 'S', group: 'secondary', ages: '11–18', min: 8, att8: 30, res: 'weak', overall: 'weak' })]);
    expect(none.noneOpen).toEqual({ primary: true, secondary: true });
    const noSec = chooseShortlist([row({ name: 'P', min: 5, rwm: 80, res: 'strong', overall: 'strong' })]);
    expect(noSec.noSchool).toEqual({ primary: false, secondary: true });
  });
});

describe('watchOut: the caveats come from the data', () => {
  const by = (n) => belsize.find(r => r.name === n);
  test.each([
    ['Christ Church Primary', 'none found in the data'],
    ["Fitzjohn's Primary", 'no current graded inspection'],
    ['The UCL Academy', 'results a little below England'],
    ['Rosary Catholic Primary', 'entry criteria: faith; no current graded inspection'],
    ['Heath School', 'no results yet; small school (31 pupils)'],
    ['South Hampstead High School', 'entry criteria: girls only, selective'],
  ])('%s: %s', (n, expected) => expect(watchOut(by(n))).toBe(expected));
  test('a long detour and an independent school with no comparable results say so', () => {
    expect(watchOut(row({ name: 'D', min: 10, rwm: 80, insp: 'good', res: 'strong', overall: 'strong', detour: true }))).toBe('the walk is much longer than the map suggests');
    expect(watchOut(row({ name: 'I', group: 'independent', ages: '11–18', min: 5, insp: 'good', overall: 'good' }))).toMatch(/IGCSEs/);                 // a senior school sits IGCSEs
    expect(watchOut(row({ name: 'P', group: 'independent', ages: '4–13', min: 5, insp: 'good', overall: 'good' }))).toBe('no published results (independent schools do not report national tests)');   // a prep school sits none
  });
});

describe('renderShortlist: the A3 section', () => {
  const section = renderShortlist(belsize, { where: 'NW3 4QS', walkingAvailable: true });
  test('titled "Where to look first", built without a model, with the three lists in order and the honest limits stated', () => {
    expect(section.heading).toBe('A3. Where to look first');
    const b = section.body;
    expect(b.indexOf('**State schools open to any child**')).toBeLessThan(b.indexOf('**State schools with entry criteria**'));
    expect(b.indexOf('**State schools with entry criteria**')).toBeLessThan(b.indexOf('**Independent schools**'));
    expect(b).toMatch(/chosen by rule, not by AI/);
    expect(b).toMatch(/admissions, catchment areas and oversubscription are not checked/);
    expect(b).toMatch(/not a ranking of the best schools/);
  });
  test('a restricted school appears only under its own heading, with its restriction', () => {
    const open = section.body.split('**State schools with entry criteria**')[0];
    expect(open).not.toMatch(/St Paul's|Holy Trinity|William Ellis|South Hampstead/);
    expect(section.body.split('**State schools with entry criteria**')[1]).toMatch(/St Paul's CofE Primary School?.*faith|St Paul's CofE Primary\*\* \(300 pupils, faith\)/);
  });
  test('every figure in a row is the table\'s own (a band is never changed)', () => {
    expect(section.body).toMatch(/The UCL Academy\*\* \(1015 pupils\) \| Secondary · 11–18 \| 0\.8 mi · 18 min \| Good \| results a little below England \|/);
  });
  test('the list is plainly a short list from the A2 table: it says so, and it does not repeat the Results column (owner feedback 2026-12-08: "tables look mostly identical")', () => {
    expect(section.body).toMatch(/a short list taken from the table above, not a second table of every school/);
    expect(section.body).toContain('| School | Phase · ages | Walk | Overall | Watch-out |');
    expect(section.body).not.toMatch(/\| Results \|/);
    expect(section.body).not.toMatch(/Attainment 8 \d|reading, writing & maths \d/);      // the figures stay in A2
  });
  test('the model block names the schools and is not part of the serialised section', () => {
    expect(Object.keys(section)).toEqual(['heading', 'body', 'flag']);
    expect(JSON.stringify(section)).not.toContain('"open"');
    const block = shortlistModelBlock(section);
    expect(block).toMatch(/State schools open to any child: Christ Church Primary; New End Primary; Fitzjohn's Primary; The UCL Academy; Heath School/);
    expect(block).toMatch(/do NOT output a shortlist table/);
  });
  test('no rows: still a section, never an error', () => {
    const s = renderShortlist([], { where: 'X', walkingAvailable: true });
    expect(s.body).toMatch(/no state primary school within a mile/i);
    expect(s.body).toMatch(/no state secondary school within a mile/i);
  });
});
