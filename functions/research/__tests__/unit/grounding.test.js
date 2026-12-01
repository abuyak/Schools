/** The grounding checker (support/grounding.js): numbers in model prose must trace to the data block. */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { extractNumbers, findUngroundedNumbers } from '../support/grounding.js';
import { buildSlimBlock } from '../../govuk.js';

const __dir = dirname(fileURLToPath(import.meta.url));
const raws = (xs) => xs.map(x => x.raw);

describe('extractNumbers', () => {
  test('money, percentages and decimals are kept', () => {
    expect(raws(extractNumbers('Fees are £9,665 per term, 93% got A–B and the score was 17.6.'))).toEqual(['£9,665', '93%', '17.6']);
  });
  test('years, section ids, small counts, dates and urls are ignored', () => {
    expect(extractNumbers('In May 2019, see A3.1 and B2: 27 January 2027, five or 3 schools, https://x.org/a/12345 ')).toEqual([]);
  });
  test('a bare integer of 10 or more counts', () => {
    expect(raws(extractNumbers('There were 152 pupils.'))).toEqual(['152']);
  });
});

describe('findUngroundedNumbers', () => {
  const data = 'Attainment 8 score | 17.6 | 15.9 |\nPupils at end of KS4 | 152 |\nNet household income | £38,600 |\n% AAB | 49.0% |';

  test('numbers present in the data are grounded', () => {
    expect(findUngroundedNumbers('Attainment 8 is 17.6 with 152 pupils and £38,600 income.', data)).toEqual([]);
  });
  test('an invented figure is flagged', () => {
    expect(raws(findUngroundedNumbers('Mean household income is £46,300.', data))).toEqual(['£46,300']);
  });
  test('rounding is tolerated (48.87 in the data, 48.9 in the prose)', () => {
    expect(findUngroundedNumbers('Points were 48.9.', 'Average points | 48.87 |')).toEqual([]);
  });
  test('49.0% in the data grounds "49%" in the prose', () => {
    expect(findUngroundedNumbers('49% reached AAB.', data)).toEqual([]);
  });
  test('a difference of two data numbers is accepted by default and rejected when strict', () => {
    expect(findUngroundedNumbers('Caterham is ahead by 1.7 points.', data)).toEqual([]);
    expect(raws(findUngroundedNumbers('Caterham is ahead by 1.7 points.', data, { allowDerived: false }))).toEqual(['1.7']);
  });
});

describe('against the real data block for Caterham', () => {
  const block = buildSlimBlock(JSON.parse(readFileSync(join(__dir, '..', 'fixtures', '125427.json'), 'utf8')));

  test('statements the live model made from this data are grounded', () => {
    const prose = 'Attainment 8 improved from 16.8 in 2024 to 17.6 in 2025. The area has a median house price of about £699,950... ' +
                  'Mean household income is relatively high at £38,600.';
    const bad = raws(findUngroundedNumbers(prose, block + '\nMedian property price | £699,950 |'));
    expect(bad).toEqual([]);                 // £38,600 is the ONS net income in the data block: a real figure, not an invention
  });

  test('a made-up figure is caught', () => {
    expect(raws(findUngroundedNumbers('Fees rose to £12,345 a term.', block))).toEqual(['£12,345']);
  });
});
