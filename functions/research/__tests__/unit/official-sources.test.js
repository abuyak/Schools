/** official-sources.js: the government sources behind an answer, listed by the server from what was really found. */
import { officialLinks, officialSourcesBody, withOfficialSources } from '../../official-sources.js';

const state = { input: 'Redriff Primary', identity: { urn: '137648', officialName: 'Redriff Primary School', isIndependent: false }, ofsted: { overall: 'Good', parentView: { q: 1 } }, performance: { KS2_25: { x: 1 }, L: { y: 1 } }, financial: { spend: 1 }, area: { imd: {} } };
const indep = { input: 'Reigate Grammar', identity: { urn: '125422', officialName: 'Reigate Grammar School', isIndependent: true }, ofsted: { overall: 'Excellent' }, performance: { KS4_25: {}, KS5_25: {} } };
const labels = (s) => officialLinks(s).map(l => l.label);

describe('officialLinks: only sources whose data reached the answer', () => {
  test('a state school with everything: the record, exam results, Ofsted, Parent View, finance, and the area sources', () => {
    expect(labels(state)).toEqual([
      'Get Information About Schools (the school record)',
      'DfE Compare school performance (exam results)',
      'Ofsted inspection reports',
      'Ofsted Parent View',
      'DfE Financial Benchmarking and Insights Tool',
      'Census 2021 (ONS, via Nomis)',
      'English Indices of Deprivation (DLUHC)',
      'HM Land Registry price paid data',
    ]);
    const urls = officialLinks(state).map(l => l.url);
    expect(urls).toContain('https://www.get-information-schools.service.gov.uk/Establishments/Establishment/Details/137648');
    expect(urls).toContain('https://www.compare-school-performance.service.gov.uk/school/137648');
    expect(urls).toContain('https://reports.ofsted.gov.uk/provider/21/137648');
  });
  test('an independent school: ISI, not Ofsted; no finance, no Parent View, no area sources when there is no such data', () => {
    expect(labels(indep)).toEqual([
      'Get Information About Schools (the school record)',
      'DfE Compare school performance (exam results)',
      'Independent Schools Inspectorate (inspection)',
    ]);
  });
  test('the L rows alone are not exam results (no Compare link), and a school with no urn lists nothing', () => {
    expect(labels({ identity: { urn: '1' }, performance: { L: {}, CENSUS: {} } })).toEqual(['Get Information About Schools (the school record)']);
    expect(officialLinks({ identity: {} })).toEqual([]);
    expect(officialLinks(null)).toEqual([]);
  });
});

describe('officialSourcesBody', () => {
  test('one school: a plain list under a sentence that says the server wrote it, not the AI', () => {
    const b = officialSourcesBody([state]);
    expect(b).toMatch(/^Government data used in the tables of this answer \(listed by School Scanner from what was found, not written by the AI\):\n- \[Get Information About Schools/);
    expect(b.split('\n').filter(l => l.startsWith('- ')).length).toBe(8);
  });
  test('two schools: one line each, with the school named', () => {
    const b = officialSourcesBody([state, indep]);
    expect(b).toContain('- **Redriff Primary School**: [Get Information About Schools');
    expect(b).toContain('- **Reigate Grammar School**: [Get Information About Schools');
    expect(b.split('\n').filter(l => l.startsWith('- ')).length).toBe(2);
  });
  test('no school found: nothing to list', () => {
    expect(officialSourcesBody([])).toBeNull();
    expect(officialSourcesBody([{ identity: null }])).toBeNull();
    expect(officialSourcesBody(undefined)).toBeNull();
  });
  test('it is third person (no I / we / our)', () => {
    expect(officialSourcesBody([state])).not.toMatch(/\b(I|we|our|us|my)\b/i);
  });
});

describe('withOfficialSources: where the section goes', () => {
  const secs = (...h) => h.map(heading => ({ heading, body: 'x', flag: 'none' }));
  const headings = (s) => s.map(x => x.heading);
  test('before the model\'s Primary Sources', () => {
    expect(headings(withOfficialSources(secs('C2. Pros and Cons', 'Primary Sources', 'Secondary Sources'), [state]))).toEqual(['C2. Pros and Cons', 'Official Sources', 'Primary Sources', 'Secondary Sources']);
    expect(headings(withOfficialSources(secs('A1', 'C4. Sources'), [state]))).toEqual(['A1', 'Official Sources', 'C4. Sources']);
  });
  test('with no model sources section: before Secondary Sources, else at the end', () => {
    expect(headings(withOfficialSources(secs('A1', 'Secondary Sources'), [state]))).toEqual(['A1', 'Official Sources', 'Secondary Sources']);
    expect(headings(withOfficialSources(secs('A1', 'B1'), [state]))).toEqual(['A1', 'B1', 'Official Sources']);
  });
  test('only once, and the input is not changed', () => {
    const once = withOfficialSources(secs('A1', 'Primary Sources'), [state]);
    expect(headings(withOfficialSources(once, [state])).filter(h => h === 'Official Sources')).toHaveLength(1);
    const input = secs('A1', 'Primary Sources');
    withOfficialSources(input, [state]);
    expect(headings(input)).toEqual(['A1', 'Primary Sources']);
  });
  test('nothing found: the sections come back untouched', () => {
    const input = secs('A1', 'Primary Sources');
    expect(withOfficialSources(input, [])).toBe(input);
  });
  test('the section is plain: flag none, and the page puts it in the verdict-and-sources group via the part label of C', () => {
    const s = withOfficialSources(secs('A1', 'Primary Sources'), [state]).find(x => x.heading === 'Official Sources');
    expect(s.flag).toBe('none');
    expect(s.body.length).toBeGreaterThan(50);
  });
});
