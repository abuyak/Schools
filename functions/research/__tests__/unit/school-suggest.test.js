import { suggestSchools, confidentCorrection } from '../../school-suggest.js';
import { wordSimilarity, sameWord } from '../../govuk.js';

const names = (q, n) => suggestSchools(q, n).map(x => x.name);

describe('suggestSchools (real bundled register)', () => {
  test.each([
    ['Dunsmow School', "Dunmow St Mary's Primary School"],
    ['Fortismer School', 'Fortismere School'],
    ['Mickelfield School', 'Micklefield School'],
    ['Redrif Primary', 'Redriff Primary, City of London Academy'],
  ])('%s -> includes %s', (typed, expected) => { expect(names(typed)).toContain(expected); });

  test('a misspelt kind-of-school word does not stop the match, and the right kind ranks first', () => {
    expect(names('Reigate Grammer School')[0]).toBe('Reigate Grammar School');
    expect(names('Caterham Scool')).toContain('Caterham School');
  });
  test('only near-best guesses: a clear winner is alone', () => { expect(names('Fortismer School')).toEqual(['Fortismere School']); });
  test('nonsense, or only school-type words: nothing to suggest', () => {
    expect(names('Zzqx Vwrp Academy')).toEqual([]);
    expect(names('Primary School')).toEqual([]);
  });
  test('open schools only, at most the limit, each with its authority and postcode', () => {
    const r = suggestSchools('Dunsmow School', 2);
    expect(r).toHaveLength(2);
    for (const x of r) expect(x).toMatchObject({ name: expect.any(String), la: 'Essex', postcode: expect.stringMatching(/\S/) });
  });
});

describe('wordSimilarity', () => {
  test.each([
    ['fortismer', 'fortismere', 0.5, 1], ['mickelfield', 'micklefield', 0.8, 0.9],   // two letters swapped = one slip
    ['can', 'canley', 0, 0], ['reigate', 'centre', 0, 0], ['mary', "mary's", 0.7, 1],
  ])('%s ~ %s is between %s and %s', (a, b, lo, hi) => {
    const v = wordSimilarity(a, b);
    expect(v).toBeGreaterThanOrEqual(lo); expect(v).toBeLessThanOrEqual(hi);
    expect(sameWord(a, b)).toBe(v > 0);
  });
});

describe('confidentCorrection: a misspelling is USED only when one school is plainly meant', () => {
  test('an obvious typo of one distinctive name is corrected', () => {
    expect(confidentCorrection('redriff primaery school')?.name).toBe('Redriff Primary, City of London Academy');
    expect(confidentCorrection('Redriff Primery')?.urn).toBe('137648');
  });
  test('a name that fits several schools about equally is NOT corrected (it stays a "did you mean")', () => {
    expect(confidentCorrection("St Mary's Primary School")).toBeNull();
    expect(confidentCorrection('Holy Trinity Primary School')).toBeNull();
  });
  test('nothing like any school, or no distinctive word: null', () => {
    expect(confidentCorrection('Zzqx Vwrp Academy')).toBeNull();
    expect(confidentCorrection('Primary School')).toBeNull();
    expect(confidentCorrection('')).toBeNull();
  });
});
