// The ISI inspection result for an independent school, matched by POSTCODE (never by name alone): a wrong match would put another school's result on the page.
import { isiFor, isiText, normPostcode, setIsiData } from '../../isi-lookup.js';

const DATA = {
  judgments: {
    byId: {
      '7201': { date: 'November 2021', url: 'https://reports.isi.net/ucs.pdf', compliance: false, academic: 'Excellent', personal: 'Excellent' },
      '5001': { date: 'April 2022', url: 'https://reports.isi.net/hall.pdf', compliance: false, academic: 'Good', personal: 'Excellent' },
      '5002': { date: 'March 2023', url: 'https://reports.isi.net/hall-junior.pdf', compliance: false, academic: 'Excellent', personal: 'Excellent' },
      '9302': { date: 'November 2024', url: 'https://reports.isi.net/rou.pdf', compliance: true, academic: null, personal: null },
      '6000': { date: null, url: 'https://reports.isi.net/odd.pdf', compliance: false, academic: null, personal: null },
    },
    byPostcode: { 'NW3 6XH': ['7201'], 'NW3 5AB': ['5001', '5002'], 'WR14 4JF': ['9302'], 'N1 1AA': ['6000'], 'E1 1AA': ['7201'] },
  },
  names: { '7201': 'university college school', '5001': 'the hall school senior', '5002': 'the hall school junior', '9302': 'malvern preparatory school', '6000': 'odd school' },
};
beforeAll(() => setIsiData(DATA));
afterAll(() => setIsiData(undefined));

describe('postcodes', () => {
  test.each([['nw3 6xh', 'NW3 6XH'], ['NW36XH', 'NW3 6XH'], [' N1  1aa ', 'N1 1AA'], [undefined, '']])('%s -> %s', (a, b) => expect(normPostcode(a)).toBe(b));
});

describe('isiFor', () => {
  test('a school at the report\'s postcode, with a shared distinctive word, gets the result, date and link', () => {
    expect(isiFor({ name: 'University College School', postcode: 'nw3 6xh' })).toMatchObject({ text: 'ISI: Excellent (November 2021)', url: 'https://reports.isi.net/ucs.pdf', date: 'November 2021', compliance: false });
  });
  test('no ISI school at that postcode: nothing (no guessing by name)', () => {
    expect(isiFor({ name: 'University College School', postcode: 'SW1A 1AA' })).toBeNull();
    expect(isiFor({ name: 'University College School', postcode: '' })).toBeNull();
  });
  test('the same postcode but a different school (no shared distinctive word): nothing', () => {
    expect(isiFor({ name: 'Maria Montessori School', postcode: 'E1 1AA' })).toBeNull();
  });
  test('two ISI schools on one campus: a distinctive word in the name decides; a tie (only "senior" or "junior" differ) gives nothing', () => {
    expect(isiFor({ name: 'The Hall School', postcode: 'NW3 5AB' })).toBeNull();                         // "hall" fits both equally: not sure which
    expect(isiFor({ name: 'The Hall School Senior', postcode: 'NW3 5AB' })).toBeNull();                   // senior / junior are not distinctive
    setIsiData({ ...DATA, names: { ...DATA.names, '5002': 'oakwood house' } });
    expect(isiFor({ name: 'The Hall School', postcode: 'NW3 5AB' })).toMatchObject({ url: 'https://reports.isi.net/hall.pdf' });
    expect(isiFor({ name: 'Oakwood House School', postcode: 'NW3 5AB' })).toMatchObject({ url: 'https://reports.isi.net/hall-junior.pdf' });
    setIsiData(DATA);
  });
  test('missing data files: nothing, not an error', () => {
    expect(isiFor({ name: 'University College School', postcode: 'NW3 6XH' }, null)).toBeNull();
  });
});

describe('old reports are marked out of date (over six years), like the state-school table', () => {
  const NOW = Date.parse('2026-12-04');
  test('a 2016 report is, a 2021 one is not', () => {
    expect(isiText({ academic: 'Excellent', personal: 'Excellent', date: 'November 2016' }, NOW)).toBe('ISI: Excellent (November 2016, out of date)');
    expect(isiText({ academic: 'Excellent', personal: 'Excellent', date: 'November 2021' }, NOW)).toBe('ISI: Excellent (November 2021)');
    expect(isiText({ academic: 'Excellent', personal: 'Excellent', date: 'January 2021' }, NOW)).toBe('ISI: Excellent (January 2021)');
  });
  test('it reaches the lookup result', () => {
    expect(isiFor({ name: 'University College School', postcode: 'NW3 6XH', now: Date.parse('2030-01-01') }).text).toContain('out of date');
  });
});

describe('isiText', () => {
  test('the wording for each kind of report', () => {
    expect(isiText({ academic: 'Good', personal: 'Good', date: 'May 2023' })).toBe('ISI: Good (May 2023)');
    expect(isiText({ academic: 'Good', personal: 'Excellent', date: 'April 2022' })).toBe('ISI: academic Good, personal Excellent (April 2022)');
    expect(isiText({ academic: 'Sound', personal: null, date: 'April 2022' })).toBe('ISI: Sound (April 2022)');
    expect(isiText({ compliance: true, date: 'November 2024' })).toBe('ISI compliance inspection (November 2024), no graded judgment');
    expect(isiText({ academic: null, personal: null, date: null })).toBe('ISI report');
  });
});
