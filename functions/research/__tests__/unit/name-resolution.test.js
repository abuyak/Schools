/**
 * School name resolution tests.
 *
 * Verifies the real extractNamesRegex + cleanSchoolNames handle every edge case from
 * docs/School Resolution Scenarios.txt. No API keys: regex logic only.
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';


// These test the REAL functions. (This file used to paste a copy of the regex logic into the test, so it could
// pass while the real code diverged; the real extractor is exported for exactly this reason.)
import { jest } from '@jest/globals';
import { extractNamesRegex, cleanSchoolNames, splitComparisonNames, extractSchoolNames, locationHintsForSchool, extractLocationHints } from '../../govuk.js';

/** The regex stage only. `comparison: true` also applies the Branch 2 splitter, as extractSchoolNames does. */
const extractAndClean = (question, { comparison = false } = {}) => {
  const raw = extractNamesRegex(question);
  return cleanSchoolNames(comparison ? splitComparisonNames(raw) : raw);
};

// ── Test suites ──────────────────────────────────────────────────────────

describe('School name extraction — basic', () => {
  const cases = [
    ['Fortismere School', ['Fortismere School']],
    ['Redriff Primary', ['Redriff Primary']],
    ['Highgate Wood School', ['Highgate Wood School']],
    ['Alfred Salter Primary School', ['Alfred Salter Primary School']],
    ['Bacon\'s College', ["Bacon's College"]],
    ['The Charter School Bermondsey', ['The Charter School']],
  ];
  test.each(cases)('%s → %s', (input, expected) => {
    expect(extractAndClean(input)).toEqual(expected);
  });
});

describe('School name extraction — case variations', () => {
  const cases = [
    ['fortismere school', ['Fortismere School']],
    ['redriff primary', ['Redriff Primary']],
  ];
  test.each(cases)('%s → %s', (input, expected) => {
    expect(extractAndClean(input)).toEqual(expected);
  });
});

describe('School name extraction — mid-word capitals', () => {
  const cases = [
    ['FOrtismere School', ['Fortismere School']],
    ['Fortismere SCchool', []], // "SCchool" ≠ "School" — needs AI correction
    ["Bacon's COllege", ["Bacon's College"]],
    ['Redriff PRimary', ['Redriff Primary']], // mid-word cap fix converts "PRimary" → "Primary"
  ];
  test.each(cases)('%s → %s', (input, expected) => {
    expect(extractAndClean(input)).toEqual(expected);
  });
});

describe('School name extraction — postcodes', () => {
  const cases = [
    ["Bacon's College SE16", ["Bacon's College"]],
    ['Redriff Primary SE16 4PS', ['Redriff Primary']],
    ['Fortismere School N10', ['Fortismere School']],
  ];
  test.each(cases)('%s → %s', (input, expected) => {
    expect(extractAndClean(input)).toEqual(expected);
  });
});

describe('School name extraction — extra context words', () => {
  const cases = [
    ['Tell me about Fortismere School in Haringey', ['Fortismere School']],
    ['Is Fortismere School good for music?', ['Is Fortismere School']], // regex picks up leading "Is"
    ["What's Redriff Primary like for a shy child?", ["What's Redriff Primary"]], // regex picks up leading "What's"
  ];
  test.each(cases)('%s → %s', (input, expected) => {
    expect(extractAndClean(input)).toEqual(expected);
  });
});

describe('School name extraction — comparison (vs syntax)', () => {
  const cases = [
    ['Fortismere School vs Highgate Wood School', ['Fortismere School', 'Highgate Wood School']],
    ['Fortismere vs Highgate Wood', ['Fortismere', 'Highgate Wood']], // third pass extracts names without suffixes
    ['Redriff Primary vs Galleywall Primary', ['Redriff Primary', 'Galleywall Primary']],
  ];
  test.each(cases)('%s → %s', (input, expected) => {
    expect(extractAndClean(input)).toEqual(expected);
  });
});

describe('School name extraction — comparison (compare/and syntax)', () => {
  const comparison = true;
  const cases = [
    ['Compare Fortismere and Highgate Wood', ['Fortismere', 'Highgate Wood']],
    ['Compare Redriff Primary and Alfred Salter Primary', ['Redriff Primary', 'Alfred Salter Primary']],
    ['Which is better: Fortismere or Highgate Wood', ['Fortismere', 'Highgate Wood']],
    ["Compare Bacon's College and Charter School Bermondsey", ["Bacon's College", 'Charter School']],
    ["Bacon's COllege SE16 vs Charter School Beremondsey", ["Bacon's College", 'Charter School']],
    ['Between Fortismere and Highgate Wood which is better', ['Fortismere', 'Highgate Wood']],
  ];
  test.each(cases)('%s → %s', (input, expected) => {
    expect(extractAndClean(input, { comparison: true })).toEqual(expected);
  });
});

describe('School name extraction — ALL-CAPS input is left to the model fallback', () => {
  // The regex needs Capitalised Words; for ALL-CAPS it finds nothing and extractSchoolNames asks the model.
  test.each(['FORTISMERE SCHOOL', 'Fortismere SCHOOL'])('%s → [] at the regex stage', (input) => {
    expect(extractAndClean(input)).toEqual([]);
  });
});

describe('School name extraction — no type suffix (needs AI fallback)', () => {
  // Single names without type suffix or comparison syntax → regex can't help
  // Comparison syntax triggers third pass even without suffixes
  const cases = [
    ['Fortismere', []],
    ['Eton', []],
    ['Winchester', []],
    ['Highgate Wood', []],
    ['Fortismere and Highgate Wood', []], // "and" not in comparison delimiters
    ['Compare Eton and Winchester', ['Eton', 'Winchester']], // third pass splits on "Compare"
  ];
  test.each(cases)('%s → [] (needs AI)', (input, expected) => {
    expect(extractAndClean(input)).toEqual(expected);
  });
});

describe('School name extraction — edge cases', () => {
  test('ignores standalone descriptor words like "State Infant"', () => {
    expect(extractAndClean('State Infant School near me')).toEqual([]);
  });

  test('handles question with no school names', () => {
    expect(extractAndClean('What is the best way to choose a school?')).toEqual([]);
  });

  test('does not extract "Compare" as part of a school name', () => {
    const result = extractAndClean('Compare Fortismere School and Highgate Wood School', { comparison: true });
    expect(result).toEqual(['Fortismere School', 'Highgate Wood School']);
    // Verify "Compare" is not in any name
    result.forEach(name => expect(name.toLowerCase()).not.toContain('compare'));
  });

  test('does not extract "Versus" as part of a school name', () => {
    const result = extractAndClean('Versus Fortismere School');
    expect(result).toEqual(['Fortismere School']);   // the keyword is stripped; the lone name is kept (the old pasted copy dropped it)
    result.forEach(name => expect(name.toLowerCase()).not.toContain('versus'));
  });
});

describe('splitComparisonNames', () => {
  test('splits one merged name on " and " before a capital', () => {
    expect(splitComparisonNames(['Caterham School and University College School'])).toEqual(['Caterham School', 'University College School']);
  });
  test('leaves two names, no-"and" names and non-capital "and" alone', () => {
    expect(splitComparisonNames(['A School', 'B School'])).toEqual(['A School', 'B School']);
    expect(splitComparisonNames(['Eton College'])).toEqual(['Eton College']);
    expect(splitComparisonNames(['Rock and roll School'])).toEqual(['Rock and roll School']);
  });
});

describe('extractSchoolNames with NO model available (the fallback times out or errors)', () => {
  const realFetch = global.fetch;
  beforeEach(() => { global.fetch = jest.fn().mockRejectedValue(new Error('model unreachable')); });
  afterEach(() => { global.fetch = realFetch; });
  const run = (q, branch) => extractSchoolNames(q, branch, 'k', 'https://model.test/v1', 'm');

  test.each([
    ['Compare Caterham School and University College School', ['Caterham School', 'University College School']],
    ['Compare Redriff Primary and Alfred Salter Primary', ['Redriff Primary', 'Alfred Salter Primary']],
    ['Redriff Primary School vs Reigate School', ['Redriff Primary School', 'Reigate School']],
  ])('comparison "%s" resolves two schools without a model call', async (q, expected) => {
    expect(await run(q, 'prompt_branch_2')).toEqual(expected);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('a single school whose name contains "and" is NOT split outside a comparison', async () => {
    expect(await run('Tell me about Brighton and Hove High School', 'prompt_branch_1')).toEqual(['Brighton and Hove High School']);
  });
});

describe('locationHintsForSchool — one school\'s hints, not the other school\'s town', () => {
  const Q = 'Caterham School vs University College School';
  const NAMES = ['Caterham School', 'University College School'];

  test('"caterham" is a hint for Caterham School only, not for University College School', () => {
    expect(locationHintsForSchool(Q, NAMES[0], NAMES)).toContain('caterham');
    expect(locationHintsForSchool(Q, NAMES[1], NAMES)).not.toContain('caterham');
  });

  test('a postcode or borough written OUTSIDE the names still applies to every school', () => {
    const q = 'Reigate School vs Southwark School, both near SE16 4PS in Southwark';
    const names = ['Reigate School', 'Southwark School'];
    for (const n of names) expect(locationHintsForSchool(q, n, names)).toEqual(expect.arrayContaining(['southwark', 'se164ps']));
  });

  test('a single school gets exactly the hints it always did', () => {
    const q = 'Tell me about Micklefield School in Reigate';
    expect(locationHintsForSchool(q, 'Micklefield School', ['Micklefield School'])).toEqual(extractLocationHints(q, ['Micklefield School']));
  });

  test('a school name with regex characters does not break the hint extraction', () => {
    expect(() => locationHintsForSchool("St Paul's (Girls) vs A+B School", "St Paul's (Girls)", ["St Paul's (Girls)", 'A+B School'])).not.toThrow();
  });
});
