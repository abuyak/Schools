/**
 * Branch 3's B5 (branch.3.area_assessment): the model reads B1-B4. It is handed the text the parent sees, the IMD decile in words,
 * and its section is taken out of the model's list so the server can place it after B4 under a fixed "AI reading" line.
 */
import { areaAssessmentModelBlock, takeB5, numbersIn, b5Check, B5_HEADING, B5_INTRO } from '../../area-b5.js';

const secs = [
  { heading: 'B1. Area Profile', body: '| Deprivation | decile |\n|---|---:|\n| Overall | 10 (less deprived) |' },
  { heading: 'B2. Crime & Safety', body: 'Crime counts, not rates: 120 in the last month.' },
  { heading: 'B3. Housing', body: '| All sales | £469,000 |' },
  { heading: 'B4. Connectivity', body: 'Canada Water: 6 min walk. Stations only.' },
  { heading: 'A1. Direct Answer', body: 'not part B' },
];

describe('areaAssessmentModelBlock', () => {
  test('hands the model exactly the B1-B4 text, with the IMD decile in words', () => {
    const block = areaAssessmentModelBlock(secs, { imd: { imdDecile: 10 } });
    expect(block).toContain('## Area facts shown in Part B (B1-B4)');
    for (const t of ['### B1. Area Profile', '### B2. Crime & Safety', 'Crime counts, not rates: 120', '| All sales | £469,000 |', 'Stations only.']) expect(block).toContain(t);
    expect(block).toContain('decile 10/10, 10 = LEAST deprived');
    expect(block).not.toContain('not part B');                                   // only B1-B4
    expect(block).toMatch(/Use ONLY these\./);
  });
  test('no IMD line without IMD data; nothing at all without Part B', () => {
    expect(areaAssessmentModelBlock(secs, {})).not.toMatch(/Deprivation \(IMD/);
    expect(areaAssessmentModelBlock([], { imd: { imdDecile: 3 } })).toBe('');
    expect(areaAssessmentModelBlock(undefined, null)).toBe('');
  });
  test('a very long section is cut, so the prompt cannot balloon', () => {
    const block = areaAssessmentModelBlock([{ heading: 'B2. Crime & Safety', body: 'x'.repeat(20000) }], null);
    expect(block.length).toBeLessThan(4200);
  });
});

describe('takeB5', () => {
  const model = [
    { heading: 'A1. Direct Answer', body: 'a1' },
    { heading: 'B5. Area Assessment', body: '- **Safety and crime:** counts are 120 in the month and are not rates.', flag: 'none' },
    { heading: 'C1. Area Scorecard', body: 'c1' },
  ];
  test('takes the model\'s B5 out, puts the fixed AI-reading line in front of it, and leaves the other sections in order', () => {
    const { b5, rest } = takeB5(model);
    expect(b5.heading).toBe(B5_HEADING);
    expect(b5.body.startsWith(B5_INTRO)).toBe(true);
    expect(b5.body).toContain('counts are 120');
    expect(b5.flag).toBe('none');
    expect(rest.map(s => s.heading)).toEqual(['A1. Direct Answer', 'C1. Area Scorecard']);
  });
  test('a missing or empty B5 gives null, and any B5 is still removed from the list', () => {
    expect(takeB5(model.filter(s => !/^B5/.test(s.heading))).b5).toBeNull();
    const empty = takeB5([{ heading: 'B5. Area Assessment', body: 'ok' }, { heading: 'C1. X', body: 'c' }]);
    expect(empty.b5).toBeNull();
    expect(empty.rest.map(s => s.heading)).toEqual(['C1. X']);
    expect(takeB5(undefined)).toEqual({ b5: null, rest: [] });
  });
});

describe('numbersIn: the numbers a sentence rests on', () => {
  test('commas, pound signs, percentages and trailing zeros are normalised; single digits are ignored', () => {
    expect([...numbersIn('£555,000 on 99 sales, 49.7% aged 25-44, 2,952 crimes, 9.50 and 10.0, 3 of 4 areas, a 5 minute walk, 0.2 miles')].sort())
      .toEqual(['0.2', '10', '25', '44', '49.7', '555000', '9.5', '99', '2952'].sort());
    expect(numbersIn(undefined).size).toBe(0);
  });
});

describe('b5Check: what the model wrote, checked against what it was given (logged, never used to change the page)', () => {
  const facts = areaAssessmentModelBlock([
    { heading: 'B2. Crime & Safety', body: '2,952 recorded crimes. Blackwall 2,827. Counts, not rates.' },
    { heading: 'B3. Housing', body: '| All sales | £555,000 | 99 |' },
  ], { imd: { imdDecile: 5 } });
  const good = `${B5_INTRO}\n\n- **Safety and crime:** 2,952 recorded crimes against 2,827 nearby; counts, not rates, so this is not a claim that the area is safe.\n- **Housing and prices:** The median is £555,000 on 99 sales.\n- **Bottom line:** The median of £555,000 rests on 99 sales, so check the street itself. Visit at school-run time.`;
  test('every number the model used is in the facts: nothing ungrounded, no market words', () => {
    expect(b5Check(good, facts)).toEqual({ numbers: 4, ungrounded: [], bannedInBottomLine: [] });
  });
  test('a number that is not in the facts is named (a figure from memory, or a sum the model made up)', () => {
    const r = b5Check(good.replace('99 sales.', '99 sales, up 12% on last year.'), facts);
    expect(r.ungrounded).toEqual(['12']);
  });
  test('market words are caught in the Bottom line only; "safe" in the safety bullet is fine', () => {
    const bad = good.replace('so check the street itself.', 'and there is strong local housing demand in this popular, sought-after area.');
    expect(b5Check(bad, facts).bannedInBottomLine.sort()).toEqual(['demand', 'popular', 'sought-after']);
    expect(b5Check(good, facts).bannedInBottomLine).toEqual([]);
    expect(b5Check(good.replace('- **Safety and crime:**', '- **Safety and crime:** popular demand,'), facts).bannedInBottomLine).toEqual([]);   // not the bottom line
  });
  test('empty input is harmless', () => { expect(b5Check('', '')).toEqual({ numbers: 0, ungrounded: [], bannedInBottomLine: [] }); });
});

