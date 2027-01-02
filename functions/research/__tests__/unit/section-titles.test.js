import { sectionTitle, withTitles, PART_A_NAMES, isPaidSection } from '../../section-titles.js';

describe('sectionTitle: the plain name the reader sees (owner feedback: remove the A/B/C prefixes and numbering)', () => {
  test.each([
    ['A1. School Identity', 'School Identity'],
    ['A2. Inspection Outcomes', 'Inspection Outcomes'],
    ['A3.1. Attainment 8', 'Attainment 8'],
    ['A3.14. Facilitating Subjects & Destinations', 'Facilitating Subjects & Destinations'],
    ['A3. Not published for these schools', 'Not published for these schools'],
    ['A3. Where to look first', 'Where to look first'],
    ['A8. Parent View (2023/24)', 'Parent View (2023/24)'],
    ["B1. What It's Like to Be a Pupil", "What It's Like to Be a Pupil"],
    ['B5. Where Pupils Go Next', 'Where Pupils Go Next'],
    ['C1. School Character — Who Thrives Here (and Who Should Look Elsewhere)', 'School Character — Who Thrives Here (and Who Should Look Elsewhere)'],
    ['C5. Sources', 'Sources'],
    ['2. Backup Routes', 'Backup Routes'],
    ['What the School Needs to Improve', 'What the School Needs to Improve'],
    ['Primary Sources', 'Primary Sources'],
  ])('%s -> %s', (heading, title) => expect(sectionTitle(heading)).toBe(title));

  test('an observations section is named after the section it comments on, with a dash', () => {
    expect(sectionTitle('A2. Observations')).toBe('Inspection Outcomes - Observations');
    expect(sectionTitle('A3. Observations')).toBe('Academic Performance - Observations');
    expect(sectionTitle('A5. Observation')).toBe('Absence & Engagement - Observations');
    expect(sectionTitle('A3. KS2 Observations')).toBe('Academic Performance (KS2) - Observations');
    expect(sectionTitle('A3. KS4 Observations')).toBe('Academic Performance (KS4) - Observations');
    expect(sectionTitle('A3. ks5 Observations')).toBe('Academic Performance (KS5) - Observations');
    for (const h of ['A3. KS2 Observations', 'A3. KS4 Observations', 'A3. KS5 Observations']) expect(isPaidSection(h)).toBe(true);
    expect(sectionTitle('A7. Observations')).toBe('Area Context - Observations');
    for (const n of [2, 3, 4, 5, 6, 7]) expect(sectionTitle(`A${n}. Observations`)).toBe(`${PART_A_NAMES[`A${n}`]} - Observations`);
  });
  test('an observations heading with no known section keeps a plain name, never a prefix', () => {
    expect(sectionTitle('A9. Observations')).toBe('Observations');
  });
  test('only the prefix goes: a name that merely contains a number or letter is left alone', () => {
    expect(sectionTitle('Key Stage 4 results')).toBe('Key Stage 4 results');
    expect(sectionTitle('B2B Admissions')).toBe('B2B Admissions');
  });
  test('nothing in, nothing broken', () => {
    expect(sectionTitle('')).toBe('');
    expect(sectionTitle(undefined)).toBe('');
  });
});

describe('withTitles: a title beside every heading, the heading untouched', () => {
  test('adds title to each section and changes nothing else', () => {
    const body = { status: 'completed', sections: [{ heading: 'A2. Observations', body: 'x', flag: 'none', _partLabel: 'Part A' }, { heading: 'C4. Sources', body: 'y' }] };
    const out = withTitles(body);
    expect(out.sections.map(s => s.title)).toEqual(['Inspection Outcomes - Observations', 'Sources']);
    expect(out.sections.map(s => s.heading)).toEqual(['A2. Observations', 'C4. Sources']);
    expect(out.sections[0]).toMatchObject({ body: 'x', flag: 'none', _partLabel: 'Part A' });
    expect(out.status).toBe('completed');
    expect(body.sections[0].title).toBeUndefined();                                        // the input is not modified
  });
  test('a body with no sections (an error, a processing marker) is returned as it is', () => {
    const b = { status: 'processing', _jobId: 'x' };
    expect(withTitles(b)).toBe(b);
    expect(withTitles({ sections: [] })).toEqual({ sections: [] });
  });
});
