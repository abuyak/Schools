/**
 * Branch 1 fixes found by cross-checking a live Reigate Grammar School report against its sources (2026-12-02):
 * KS5 figures the DfE publishes but we did not show, ISI recommendation text cut mid-word, a red flag on every ISI suggestion,
 * "Not applicable" phase and admissions, boarding, and what each A7 row covers.
 */
import { loadEesMap, buildNamespace, KS5_OVERLAY } from '../../ees-school.js';
import { extractISIRecommendations } from '../../independent.js';
import { phaseLabel, admissionsLabel, boardingLabel, ks5BandWords, computeFlags, imdPlain, imdRating, correctDeprivationRow, imdDirectionWrong } from '../../govuk.js';

const IMPROVEMENT = 'What the School Needs to Improve';          // the section's heading is the key its flag is stored under

describe('KS5: figures the DfE publishes are connected (the generated map had dropped them)', () => {
  const spec = loadEesMap().KS5;
  const opt = (label, option) => Object.entries(spec.filterOptions).find(([, [l, o]]) => l === label && o === option)[0];
  const ind = (col) => spec.indicatorIds[col];
  // The real 2024/25 and earlier A level rows the DfE publishes for Reigate Grammar School (URN 125422), "Total" disadvantaged status.
  const rowFor = (period, values) => ({ timePeriod: { period }, filters: { a: opt('Disadvantaged status', 'Total'), b: opt('Exam cohort', 'A level') }, values });
  const api = [
    rowFor('2024/2025', { [ind('aps_per_entry')]: '47.82', [ind('aps_per_entry_grade')]: 'A-', [ind('best_three_alevels_aps')]: '48.40', [ind('best_three_alevels_grade')]: 'A', [ind('value_added')]: '0.04', [ind('value_added_lower_ci')]: '-0.07', [ind('value_added_upper_ci')]: '0.15', [ind('progress_banding')]: 'Average', [ind('end1618_student_count')]: '138' }),
    rowFor('2023/2024', { [ind('aps_per_entry')]: '51.35', [ind('aps_per_entry_grade')]: 'A', [ind('value_added')]: '0.32', [ind('progress_banding')]: 'Above average' }),
    rowFor('2022/2023', { [ind('aps_per_entry')]: '49.27', [ind('aps_per_entry_grade')]: 'A' }),
    rowFor('2021/2022', { [ind('aps_per_entry')]: '51.49', [ind('aps_per_entry_grade')]: 'A' }),
  ];
  const ns = Object.fromEntries(buildNamespace(spec, api).map(r => [r.variable, r.value]));

  test('A-level progress: the score, both ends of its range and the band (page used to say "no data")', () => {
    expect(ns.VA_INS_ALEV).toBe('0.04'); expect(ns.LCI_INS_ALEV).toBe('-0.07'); expect(ns.UCI_INS_ALEV).toBe('0.15');
    expect(ns.PROGRESS_BAND_ALEV).toBe('3');                                  // stored as the old CSV's code (3 = average); the page turns it into words
    expect(ns.PROGRESS_BAND_ALEV_24).toBe('2');
  });
  test('average grade and best-3 grade, this year and the three before', () => {
    expect(ns.TALLPPEGRD_ALEV_1618).toBe('A-'); expect(ns.TB3PTSE_GRD).toBe('A');
    expect([ns.TALLPPEGRD_ALEV_1618_24, ns.TALLPPEGRD_ALEV_1618_23, ns.TALLPPEGRD_ALEV_1618_22]).toEqual(['A', 'A', 'A']);
  });
  test('average A-level points for ALL four years (the two earliest were dashes although the DfE publishes them)', () => {
    expect([ns.TALLPPE_ALEV_1618, ns.TALLPPE_ALEV_1618_24, ns.TALLPPE_ALEV_1618_23, ns.TALLPPE_ALEV_1618_22]).toEqual(['47.82', '51.35', '49.27', '51.49']);
  });
  test('students at the end of 16-18 study', () => { expect(ns.TALLPUP_1618).toBe('138'); });
  test('the number of A-level students is deliberately NOT mapped: the DfE count is a different measure from the old CSV\'s', () => {
    expect(KS5_OVERLAY).not.toHaveProperty('TALLPUP_ALEV_1618');
    expect(ns).not.toHaveProperty('TALLPUP_ALEV_1618');
  });
  test('every column and filter the overlay names exists in the generated map (a regenerated map that renamed one fails here, not on the page)', () => {
    for (const [name, v] of Object.entries(KS5_OVERLAY)) {
      expect(spec.indicatorIds[v.c]).toBeDefined();
      for (const [label, option] of Object.entries(v.f)) expect(Object.values(spec.filterOptions).some(([l, o]) => l === label && o === option)).toBe(true);
      if (v.p) expect(spec.periods[spec.periods.indexOf(spec.period) + v.p]).toBeDefined();
      expect(typeof name).toBe('string');
    }
  });
  test('a mapping the generator produced always wins over the overlay', () => {
    const generated = { ...spec.vars };
    for (const k of Object.keys(KS5_OVERLAY)) if (k in generated && generated[k] !== KS5_OVERLAY[k]) expect(generated[k].c).toBeDefined();
    expect(spec.vars.TALLPPE_ALEV_1618).toEqual(expect.objectContaining({ c: 'aps_per_entry' }));       // the generated entry, untouched
  });
  test('suppressed values stay suppressed (the DfE shows "z" for a figure it will not publish)', () => {
    const z = [rowFor('2024/2025', { [ind('value_added')]: 'z', [ind('progress_banding')]: 'z', [ind('aps_per_entry_grade')]: 'c' })];
    const out = Object.fromEntries(buildNamespace(spec, z).map(r => [r.variable, r.value]));
    expect(out).not.toHaveProperty('VA_INS_ALEV'); expect(out).not.toHaveProperty('PROGRESS_BAND_ALEV'); expect(out).not.toHaveProperty('TALLPPEGRD_ALEV_1618');
  });
});

describe('ks5BandWords', () => {
  test('codes 1-5 become words; anything else is returned as it came', () => {
    expect([1, 2, 3, 4, 5].map(ks5BandWords)).toEqual(['Well above average', 'Above average', 'Average', 'Below average', 'Well below average']);
    expect(ks5BandWords('Average')).toBe('Average'); expect(ks5BandWords('—')).toBe('—'); expect(ks5BandWords(undefined)).toBeUndefined();
  });
});

describe('ISI recommendations: the text ended mid-word with the next heading in it, and ran together as one paragraph', () => {
  const REC = 'Recommendation\n3.3\nThe school is advised to make the following improvement.';
  const ITEM = 'Enable pupils to deepen their understanding of others’ faiths, beliefs, cultures, traditions and gender identity.';
  const WANT = `The school is advised to make the following improvement.\n\n- ${ITEM}`;

  test('as it was live: the next heading is NOT numbered, so the old 250-character cut ran into it (a sentence is kept, the fragment is dropped)', () => {
    const live = `${REC} ${ITEM} The quality of the pupils’ academic and other achieve`;
    expect(extractISIRecommendations(live)).toBe(WANT);
  });
  test('with the PDF bullet glyph: a bullet list, glyph kept as a list marker (it used to be deleted)', () => {
    expect(extractISIRecommendations(`${REC}\n ${ITEM}\nThe quality of the pupils’ academic and other achievement\n3.4 Pupils make excellent progress.`)).toBe(WANT);
  });
  test('two recommendations are two bullets', () => {
    const out = extractISIRecommendations(`Recommendation\n3.3\nThe school is advised to make the following improvements.\n Do the first thing well.\n Do the second thing better.\nThe quality of the pupils’ academic`);
    expect(out).toBe('The school is advised to make the following improvements.\n\n- Do the first thing well.\n- Do the second thing better.');
  });
  test('a numbered next heading still ends it (older reports)', () => {
    expect(extractISIRecommendations(`${REC} ${ITEM}\n4.1 The quality of the pupils’ academic and other achievements\n4.2 Pupils achieve well.`)).toBe(WANT);
  });
  test('never ends mid-word: a long run with no heading is cut at the last full sentence', () => {
    const long = `${REC} ${'This is a sentence about the school. '.repeat(40)}and then it trails off mid-wo`;
    const out = extractISIRecommendations(long);
    expect(out.length).toBeLessThanOrEqual(760);
    expect(out.trim().endsWith('.')).toBe(true);
    expect(out).not.toMatch(/mid-wo/);
  });
  test('the "material change" compliance recommendation is not the quality one (unchanged behaviour); no recommendation at all is null', () => {
    expect(extractISIRecommendations('Recommendation\n3.1 material change to the school.')).toBeNull();
    expect(extractISIRecommendations('Nothing relevant here')).toBeNull();
  });
});

describe('the flag on the "What the School Needs to Improve" section', () => {
  const school = (overall, extra = {}) => ({ ofsted: { overall, nextSteps: 'A recommendation.', ...extra }, performance: {}, identity: {} });
  test('an ISI recommendation is a suggestion, so it is GREEN: it was RED for every independent school (the rule tested a lower-cased grade against an uppercase pattern)', () => {
    expect(computeFlags(school('ISI: Excellent'))[IMPROVEMENT]).toBe('green');
    expect(computeFlags(school('ISI: Good'))[IMPROVEMENT]).toBe('green');
  });
  test('an Ofsted action point on a state school is still RED', () => {
    expect(computeFlags(school('Good'))[IMPROVEMENT]).toBe('red');
  });
});

describe('A1 wording for the register fields that are "Not applicable" for an independent school', () => {
  test('phase is worked out from the age range when the register says "Not applicable"', () => {
    expect(phaseLabel('Not applicable', 2, 18)).toBe('All-through');
    expect(phaseLabel('Not applicable', 4, 18)).toBe('All-through');
    expect(phaseLabel('Not applicable', 10, 19)).toBe('Secondary with sixth form');
    expect(phaseLabel('Not applicable', 11, 16)).toBe('Secondary');
    expect(phaseLabel('Not applicable', 3, 11)).toBe('Primary');
    expect(phaseLabel('Primary', 3, 11)).toBe('Primary');                      // a real phase is never overwritten
    expect(phaseLabel(undefined, undefined, undefined)).toBe('');
  });
  test('admissions: an independent school sets its own (it has no council scheme); a real value is kept as it is', () => {
    expect(admissionsLabel('Not applicable', true)).toMatch(/^Set by the school itself/);
    expect(admissionsLabel(undefined, true)).toMatch(/^Set by the school itself/);
    expect(admissionsLabel('Selective', true)).toBe('Selective');
    expect(admissionsLabel('Not applicable', false)).toBe('Not applicable');
    expect(admissionsLabel(null, false)).toBe('—');
  });
  test('boarding', () => {
    expect(boardingLabel('No boarders')).toBe('Day school (no boarders)');
    expect(boardingLabel('Boarding school')).toBe('Boarding school');
  });
});

describe('IMD decile direction (10 = LEAST deprived): the quick take said "decile 10 ... among the most deprived" and rated it weak', () => {
  test('plain words say which way, for every decile', () => {
    expect(imdPlain(10)).toMatch(/LEAST deprived/);
    expect(imdPlain(9)).toMatch(/less deprived than most/);
    expect(imdPlain(5)).toMatch(/middle/);
    expect(imdPlain(2)).toMatch(/more deprived than most/);
    expect(imdPlain(1)).toMatch(/MOST deprived/);
    expect(imdPlain(null)).toBe('');
    expect(['weak', 'mixed', 'good']).toEqual([imdRating(1), imdRating(5), imdRating(10)]);
    expect([imdRating(3), imdRating(4), imdRating(7), imdRating(8)]).toEqual(['weak', 'mixed', 'mixed', 'good']);
  });
  test('the model\'s deprivation row is replaced by the data; other rows are untouched', () => {
    const card = [
      { dimension: 'Ofsted', rating: 'good', note: 'Good in 2019.' },
      { dimension: 'Neighbourhood deprivation', rating: 'weak', note: 'The neighbourhood around the school is in IMD decile 10 (1=most deprived).' },
    ];
    const out = correctDeprivationRow(card, 10);
    expect(out[0]).toEqual(card[0]);
    expect(out[1].rating).toBe('good');
    expect(out[1].note).toMatch(/IMD decile 10 of 10 \(1 = most deprived, 10 = least deprived\): among the LEAST deprived/);
    expect(correctDeprivationRow(card, 2)[1].rating).toBe('weak');
    expect(correctDeprivationRow(card, null)).toBe(card);                     // no data: leave it alone
    expect(correctDeprivationRow(card, 'x')).toBe(card);
  });
  test('prose that gets the direction backwards is detected (it is logged, not rewritten)', () => {
    const wrong = 'the area around the school is in IMD decile 10, so it is among the most deprived areas.';
    expect(imdDirectionWrong(wrong, 10)).toBe(true);
    expect(imdDirectionWrong('the area is in IMD decile 10, among the least deprived in England.', 10)).toBe(false);
    expect(imdDirectionWrong('the area is among the least deprived', 1)).toBe(true);
    expect(imdDirectionWrong('the area is among the most deprived', 1)).toBe(false);
    expect(imdDirectionWrong(wrong, null)).toBe(false);
    expect(imdDirectionWrong('mid-range deprivation', 5)).toBe(false);
  });
});
