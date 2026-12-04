/**
 * The verdict block (platform.verdict_block): the words are cleaned, the colour comes from the data (never the model), Branch 3's
 * verdict is computed from the area assessment, and a headline that disagrees with its colour is detected.
 */
import { cleanVerdict, toneFromScorecard, toneWithOutlook, mattersFromQuestion, buildVerdict, areaVerdict, verdictToneMismatch } from '../../verdict.js';

const card = (...ratings) => ratings.map((rating, i) => ({ dimension: `D${i}`, rating, note: 'n' }));

describe('cleanVerdict', () => {
  test('keeps a usable headline and reason, strips markdown, collapses spaces, bounds the length', () => {
    expect(cleanVerdict({ headline: '  A **solid**   primary, strong in maths ', reason: 'KS2 maths is 80%.' })).toEqual({ headline: 'A solid primary, strong in maths', reason: 'KS2 maths is 80%.' });
    const long = cleanVerdict({ headline: 'word '.repeat(80), reason: 'x '.repeat(300) });
    expect(long.headline.length).toBeLessThanOrEqual(160);
    expect(long.reason.length).toBeLessThanOrEqual(260);
    expect(long.headline.endsWith('…')).toBe(true);
  });
  test('no usable headline means no verdict (the page then shows its plain header)', () => {
    for (const raw of [null, undefined, {}, { headline: '' }, { headline: 'Good' }, { headline: '   ', reason: 'r' }, 'text']) expect(cleanVerdict(raw)).toBeNull();
  });
  test('a missing reason is allowed', () => { expect(cleanVerdict({ headline: 'A solid choice overall' })).toEqual({ headline: 'A solid choice overall', reason: '' }); });
});

describe('toneFromScorecard: the colour is worked out from the ratings', () => {
  test.each([
    [card('strong', 'good', 'good'), 'good'],
    [card('good', 'good'), 'good'],
    [card('good', 'mixed', 'good'), 'mixed'],
    [card('strong', 'mixed', 'mixed'), 'mixed'],
    [card('good', 'weak', 'good'), 'mixed'],                // one weak row among good ones is a watchout, not a caution
    [card('good', 'weak', 'weak'), 'caution'],              // two weak rows
    [card('weak', 'mixed', 'mixed'), 'caution'],            // average below zero
    [card('good', 'unknown', 'unknown'), null],             // fewer than two rated rows: no colour on one number
    [[], null], [undefined, null],
  ])('%j -> %s', (sc, tone) => { expect(toneFromScorecard(sc)).toBe(tone); });
});

describe('mattersFromQuestion', () => {
  test('finds the note the page joined in, and nothing when it is absent', () => {
    expect(mattersFromQuestion('Tell me about X. What matters to me: creative and sporty.')).toBe('creative and sporty.');
    expect(mattersFromQuestion('Tell me about X.')).toBe('');
    expect(mattersFromQuestion(undefined)).toBe('');
    expect(mattersFromQuestion(`Q. What matters to me: ${'a '.repeat(400)}`).length).toBeLessThanOrEqual(300);
  });
});

describe('buildVerdict', () => {
  const raw = { headline: 'A solid, well-run primary school', reason: '73% met the expected standard.' };
  test('Branch 1: the colour is the scorecard\'s, and the note is echoed when the parent gave one', () => {
    const v = buildVerdict({ raw, scorecard: card('good', 'strong', 'good'), question: 'Tell me about X. What matters to me: maths.', branch: 'prompt_branch_1' });
    expect(v).toEqual({ headline: 'A solid, well-run primary school', reason: '73% met the expected standard.', tone: 'good', matters: 'maths.' });
  });
  test('Branch 1 with too few rated rows is neutral, not coloured', () => {
    expect(buildVerdict({ raw, scorecard: card('good'), question: 'Q', branch: 'prompt_branch_1' }).tone).toBe('neutral');
  });
  test('Branch 2 is always neutral: "which school is better" is not a good or bad result', () => {
    expect(buildVerdict({ raw, scorecard: card('weak', 'weak', 'weak'), question: 'Q', branch: 'prompt_branch_2' }).tone).toBe('neutral');
  });
  test('no matters key when there is no note; null when the words are unusable', () => {
    expect('matters' in buildVerdict({ raw, scorecard: card('good', 'good'), question: 'Q', branch: 'prompt_branch_1' })).toBe(false);
    expect(buildVerdict({ raw: {}, scorecard: card('good', 'good'), question: 'Q', branch: 'prompt_branch_1' })).toBeNull();
  });
});

describe('toneWithOutlook: the model\'s outlook can only LOWER the colour (a strong scorecard, but "probably not the best fit for your child")', () => {
  test.each([
    ['good', 'positive', 'good'], ['good', 'mixed', 'mixed'], ['good', 'negative', 'caution'],
    ['mixed', 'positive', 'mixed'], ['mixed', 'mixed', 'mixed'], ['mixed', 'negative', 'caution'],
    ['caution', 'positive', 'caution'], ['neutral', 'positive', 'neutral'], ['neutral', 'negative', 'caution'],
    ['good', undefined, 'good'], ['good', 'nonsense', 'good'],
  ])('%s + %s -> %s', (base, outlook, expected) => { expect(toneWithOutlook(base, outlook)).toBe(expected); });
  test('buildVerdict applies it on Branch 1 and ignores it on Branch 2', () => {
    const raw = { headline: 'Probably not the best fit for a creative child', reason: 'Exam-heavy.', outlook: 'negative' };
    expect(buildVerdict({ raw, scorecard: card('strong', 'strong', 'good'), question: 'Q', branch: 'prompt_branch_1' }).tone).toBe('caution');
    expect(buildVerdict({ raw, scorecard: card('strong', 'strong', 'good'), question: 'Q', branch: 'prompt_branch_2' }).tone).toBe('neutral');
    expect(buildVerdict({ raw: { ...raw, outlook: 'positive' }, scorecard: card('strong', 'strong', 'good'), question: 'Q', branch: 'prompt_branch_1' }).tone).toBe('good');
  });
});

describe('areaVerdict (Branch 3): computed from the assessment, no model, headline in counts', () => {
  const a = (primary, secondary, { priOpen = 3, priAll = 6, secOpen = 1, secAll = 4 } = {}) => ({
    primary: { rating: primary, open: { length: priOpen }, all: { length: priAll } },
    secondary: { rating: secondary, open: { length: secOpen }, all: { length: secAll } },
  });
  test('the live SE16 case: 4 of 23 primaries and 1 of 6 secondaries is said in numbers, not as a "strong choice"', () => {
    const v = areaVerdict(a('strong', 'mixed', { priOpen: 4, priAll: 23, secOpen: 1, secAll: 6 }), 'SE16 2TU');
    expect(v.headline).toBe('4 well-rated state primaries within a mile, but only 1 well-rated state secondary open to any child');
    expect(v.reason).toBe('Of 23 state primaries and 6 state secondaries within a mile, 4 and 1 are Strong or Good on inspection and results and open to any child.');
    expect(v.headline).not.toMatch(/strong choice/i);
    expect(v.tone).toBe('mixed');
  });
  test('singular and plural, none, and no secondary at all', () => {
    expect(areaVerdict(a('mixed', 'good', { priOpen: 1, secOpen: 3 }), 'q').headline).toBe('1 well-rated state primary within a mile, and 3 well-rated state secondaries');
    expect(areaVerdict(a('weak', 'weak', { priOpen: 0, secOpen: 0 }), 'q').headline).toBe('No well-rated state primary open to any child within a mile, but no well-rated state secondary open to any child');
    expect(areaVerdict(a('strong', 'weak', { secAll: 0, secOpen: 0 }), 'q').headline).toBe('3 well-rated state primaries within a mile, and no state secondary within a mile');
  });
  test('the colour: good on both is green; mixed is amber; a weak primary or a weak existing secondary offer is a caution', () => {
    expect(areaVerdict(a('good', 'strong'), 'q').tone).toBe('good');
    expect(areaVerdict(a('mixed', 'good'), 'q').tone).toBe('mixed');
    expect(areaVerdict(a('weak', 'good'), 'q').tone).toBe('caution');
    expect(areaVerdict(a('strong', 'weak'), 'q').tone).toBe('caution');
    // an absent phase is NOT RATED (never weak): the colour comes from the phases that exist
    expect(areaVerdict(a('strong', 'unknown', { secAll: 0, secOpen: 0 }), 'q').tone).toBe('good');
    expect(areaVerdict(a('weak', 'unknown', { secAll: 0, secOpen: 0 }), 'q').tone).toBe('caution');
    expect(areaVerdict(a('unknown', 'unknown', { priAll: 0, priOpen: 0, secAll: 0, secOpen: 0 }), 'q').tone).toBe('neutral');      // nothing to rate: no colour
  });
  test('carries the parent\'s note', () => { expect(areaVerdict(a('good', 'good'), 'Q? What matters to me: a short walk.').matters).toBe('a short walk.'); });
});

describe('verdictToneMismatch: an upbeat headline on a caution bar (or the reverse) is detected', () => {
  test.each([
    [{ headline: 'A strong, well-run school', tone: 'caution' }, true],
    [{ headline: 'A poor fit for your child', tone: 'good' }, true],
    [{ headline: 'A strong school with a worrying attendance record', tone: 'caution' }, false],
    [{ headline: 'A solid choice overall', tone: 'good' }, false],
    [{ headline: 'Reigate Parish is the better choice', tone: 'neutral' }, false],
    [null, false],
  ])('%j -> %s', (v, expected) => { expect(verdictToneMismatch(v)).toBe(expected); });
});

describe('areaVerdict: strong schools with entry criteria are mentioned (Kingston)', () => {
  const base = { primary: { rating: 'mixed', open: { length: 1 }, all: { length: 10 } }, secondary: { rating: 'weak', open: { length: 0 }, all: { length: 2 } } };
  const head = '1 well-rated state primary within a mile, but no well-rated state secondary open to any child';
  const tiffin = { name: 'Tiffin School', restrictions: ['boys only', 'selective'] };
  const faith = (n) => ({ name: `Faith School ${n}`, restrictions: ['faith'] });
  test('a selective school is named with its criteria; faith schools are only counted', () => {
    expect(areaVerdict({ ...base, restrictedAll: [tiffin] }, 'q').headline).toBe(`${head}; plus Tiffin School (boys only, selective), strong but entry is by test`);
    expect(areaVerdict({ ...base, restrictedAll: [tiffin, faith(1), faith(2), faith(3), faith(4)] }, 'q').headline)
      .toBe(`${head}; plus Tiffin School (boys only, selective), strong but entry is by test, and 4 faith or single-sex schools`);
    expect(areaVerdict({ ...base, restrictedAll: [tiffin, faith(1)] }, 'q').headline).toMatch(/, and 1 faith or single-sex school$/);
  });
  test('two selective schools are both named; more are counted', () => {
    const girls = { name: "Tiffin Girls'", restrictions: ['girls only', 'selective'] };
    expect(areaVerdict({ ...base, restrictedAll: [tiffin, girls] }, 'q').headline).toMatch(/; plus Tiffin School \(boys only, selective\) and Tiffin Girls' \(girls only, selective\), strong but entry is by test$/);
    const third = { name: 'Grammar Three', restrictions: ['selective'] };
    expect(areaVerdict({ ...base, restrictedAll: [tiffin, girls, third] }, 'q').headline).toMatch(/ and 1 more selective, strong but entry is by test$/);
  });
  test('faith schools only: counted, with one example; none leaves the headline as it was', () => {
    expect(areaVerdict({ ...base, restrictedAll: [faith(1), faith(2)] }, 'q').headline).toBe(`${head}; plus 2 faith or single-sex schools with entry criteria, such as Faith School 1 (faith)`);
    expect(areaVerdict({ ...base, restrictedAll: [] }, 'q').headline).toBe(head);
    expect(areaVerdict(base, 'q').headline).not.toMatch(/plus/);                                   // old callers without the field
  });
  test('the colour is unchanged by them (it still follows the open-school depth)', () => {
    expect(areaVerdict({ ...base, restrictedAll: [tiffin] }, 'q').tone).toBe('caution');
  });
});
