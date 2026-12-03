/**
 * The verdict block (platform.verdict_block): the words are cleaned, the colour comes from the data (never the model), Branch 3's
 * verdict is computed from the area assessment, and a headline that disagrees with its colour is detected.
 */
import { cleanVerdict, toneFromScorecard, mattersFromQuestion, buildVerdict, areaVerdict, verdictToneMismatch } from '../../verdict.js';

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

describe('areaVerdict (Branch 3): computed from the assessment, no model', () => {
  const a = (primary, secondary, { priOpen = 3, priAll = 6, secOpen = 1, secAll = 4 } = {}) => ({
    primary: { rating: primary, open: { length: priOpen }, all: { length: priAll } },
    secondary: { rating: secondary, open: { length: secOpen }, all: { length: secAll } },
  });
  test('strong primary and thin secondary: the headline says both, the colour is mixed', () => {
    const v = areaVerdict(a('strong', 'weak'), 'SE16 2TU');
    expect(v.headline).toBe('Strong choice of state primaries, thin for secondary');
    expect(v.reason).toBe('3 of 6 state primaries and 1 of 4 state secondaries within a mile are Strong or Good on inspection and results, open to any child and an easy walk.');
    expect(v.tone).toBe('caution');                       // a weak secondary offer is a caution
  });
  test('good on both is green; mixed is amber; a weak primary offer is a caution', () => {
    expect(areaVerdict(a('good', 'strong'), 'q').tone).toBe('good');
    expect(areaVerdict(a('mixed', 'good'), 'q').tone).toBe('mixed');
    expect(areaVerdict(a('weak', 'good'), 'q').tone).toBe('caution');
  });
  test('no state secondary within a mile is said plainly and does not by itself make a caution', () => {
    const v = areaVerdict(a('strong', 'weak', { secAll: 0, secOpen: 0 }), 'q');
    expect(v.headline).toBe('Strong choice of state primaries, no state secondary within a mile');
    expect(v.tone).toBe('mixed');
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
