/** UNIT: Oxford and Cambridge admissions for one school (oxbridge.js; feedback ticket 2027-01-02). */
import { findOxbridge, renderOxbridge, oxbridgeModelLine, addOxbridgeArea, hasOxbridgeOffers, OXBRIDGE_AREA_LABEL } from '../../oxbridge.js';

describe('findOxbridge: matched by postcode AND name, never by guess', () => {
  test('a school is found by its postcode and name (with or without the space, any case)', () => {
    expect(findOxbridge({ officialName: 'The Latymer School', postcode: 'N9 9TN' })?.n).toBe('The Latymer School');
    expect(findOxbridge({ officialName: 'Caterham School', postcode: 'cr36ya' })?.n).toBe('Caterham School');
  });
  test('two schools that share a name word are told apart by postcode', () => {
    expect(findOxbridge({ officialName: 'Latymer Upper School', postcode: 'W6 9LR' })?.n).toBe('Latymer Upper School');
    expect(findOxbridge({ officialName: 'The Godolphin and Latymer School', postcode: 'W6 0PG' })?.n).toBe('The Godolphin and Latymer School');
  });
  test('a different school at the same postcode, an unknown postcode, or missing details is no match', () => {
    expect(findOxbridge({ officialName: 'Totally Different Academy', postcode: 'N9 9TN' })).toBeNull();
    expect(findOxbridge({ officialName: 'The Latymer School', postcode: 'ZZ1 1ZZ' })).toBeNull();
    expect(findOxbridge({ officialName: 'The Latymer School' })).toBeNull();
    expect(findOxbridge(null)).toBeNull();
  });
});

describe('renderOxbridge: what the reader sees', () => {
  const rec = findOxbridge({ officialName: 'The Latymer School', postcode: 'N9 9TN' });
  const text = renderOxbridge(rec);
  test('a table with applications, offers and places taken up for each university, and the years', () => {
    expect(text).toContain('| Applications from this school | 623 | 236 |');
    expect(text).toContain('| Offers | 174–176 | 67 |');                  // a range where the university hides counts under 3
    expect(text).toContain('| Places taken up | 167–169 | 62 |');
    expect(text).toContain('| Years covered | 2006–2023 | 2020–2024 |');
  });
  test('per-year size and the school\'s own offer rate, stated as what they are', () => {
    expect(text).toMatch(/about 10 Oxford offers a year and about 13 Cambridge offers a year/);
    expect(text).toMatch(/28% of Oxford applicants and 28% of Cambridge applicants received an offer/);
  });
  test('it says the totals are cumulative, that small counts are hidden, and links both universities', () => {
    expect(text).toMatch(/Totals across the years shown, not one year/);
    expect(text).toMatch(/Counts under 3 are hidden/);
    expect(text).toContain('https://www.ox.ac.uk/adstats');
    expect(text).toContain('https://www.undergraduate.study.cam.ac.uk/apply/before/application-statistics');
  });
  test('the model gets one line with the same figures, told not to repeat them or search for others', () => {
    const line = oxbridgeModelLine(rec);
    expect(line).toMatch(/Oxford 2006–2023: 623 applications, 174–176 offers, 167–169 places taken up/);
    expect(line).toMatch(/do not repeat them, do not search for other Oxbridge numbers/);
  });
});

describe('addOxbridgeArea', () => {
  const rec = findOxbridge({ officialName: 'The Latymer School', postcode: 'N9 9TN' });
  test('adds a sixth-form area at the end of the A3 body, once; leaves other sections alone', () => {
    const sections = [{ heading: 'A2. Inspection Outcomes', body: 'x' }, { heading: 'A3. Academic Performance', body: '::phase:: Sixth form — Key Stage 5 (A-level)\n\nA-levels' }];
    expect(addOxbridgeArea(sections, rec)).toBe(true);
    expect(sections[0].body).toBe('x');
    expect(sections[1].body).toContain(`::phase:: ${OXBRIDGE_AREA_LABEL}`);
    expect(sections[1].body.indexOf('A-levels')).toBeLessThan(sections[1].body.indexOf(OXBRIDGE_AREA_LABEL));
  });
  test('no record, no offers at either university, or no A3 section: nothing is added', () => {
    const a3 = () => [{ heading: 'A3. Academic Performance', body: 'b' }];
    expect(addOxbridgeArea(a3(), null)).toBe(false);
    const none = { n: 'x', p: 'X1', s: 'State', ox: { a: [3, 3], o: [0, 0], c: [0, 0], y: [2006, 2023, 18] }, cam: { a: [0, 0], o: [0, 0], c: [0, 0], y: null } };
    expect(hasOxbridgeOffers(none)).toBe(false);
    expect(addOxbridgeArea(a3(), none)).toBe(false);
    expect(addOxbridgeArea([{ heading: 'A2. Inspection Outcomes', body: 'x' }], rec)).toBe(false);
  });
});
