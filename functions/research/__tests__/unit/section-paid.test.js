/**
 * Which sections will sit behind the paywall (section-titles.js: isPaidSection, PAID_TITLES). The server marks them `paid: true`; the page tints them when
 * the feature platform.paywall_preview is on. This test also makes every section the main model writes, in every branch, either paid or deliberately free, so a
 * new section cannot slip in without somebody deciding which.
 */
import { isPaidSection, PAID_TITLES, FREE_MODEL_TITLES, sectionTitle, withTitles } from '../../section-titles.js';
import { AI_SECTIONS } from '../support/fake-model.js';

describe('isPaidSection', () => {
  test.each([
    ['A2. Observations'], ['A7. Observations'], ['B1. Pupil Experience'], ['B2. Admissions'], ['B3. Extracurricular & Clubs'], ['B4. Community Sentiment'], ['B5. Destinations'],
    ['C1. School Character'], ['C2. Pros and Cons'], ['C3. Next Steps'], ['B4. What Parents Say'], ['B5. Where Pupils Go Next'], ['C1. Head-to-Head Verdict'],
    ['C2. Which Child Thrives Where'], ['C3. Tradeoffs'], ['C4. Best Next Move'],
    ['A4. Area Strengths & Weaknesses'], ['B5. Area Assessment'], ['C2. Tradeoffs & Risks'], ['C3. Best Next Moves'],
  ])('%s is behind the paywall', (h) => expect(isPaidSection(h)).toBe(true));

  test.each([
    ['A1. Direct Answer'], ['A1. School Identity'], ['A2. Inspection Outcomes'], ['A3. Academic Performance'], ['A3.1. Attainment 8'], ['A4. Intake & Cohort'], ['A6. Financial Health'],
    ['A2. Nearby Schools'], ['A3. Where to look first'], ['A3. Your Priority'], ['A3. Your Wishes'],
    ['B1. Area Profile'], ['B2. Crime & Safety'], ['B3. Housing'], ['B4. Connectivity'], ['C1. Area Scorecard'],
    ['C4. Sources'], ['C5. Sources'], ['Primary Sources'], ['Secondary Sources'], ['Official Sources'], ['A3. Not published for these schools'],
  ])('%s is free', (h) => expect(isPaidSection(h)).toBe(false));

  test('nothing breaks on odd input', () => {
    for (const h of [undefined, null, '', 42, {}]) expect(isPaidSection(h)).toBe(false);
  });
});

describe('every section the main model writes is paid or deliberately free', () => {
  test.each(['prompt_branch_1', 'prompt_branch_2', 'prompt_branch_3'])('%s', (branch) => {
    for (const h of AI_SECTIONS[branch]) {
      const t = sectionTitle(h);
      const decided = isPaidSection(h) || FREE_MODEL_TITLES.has(t);
      expect([h, decided]).toEqual([h, true]);
    }
  });
  test('no title is on both lists', () => {
    for (const t of PAID_TITLES) expect(FREE_MODEL_TITLES.has(t)).toBe(false);
  });
});

describe('withTitles marks paid sections', () => {
  test('adds paid: true to a paid section only, and leaves the heading and every other field alone', () => {
    const body = { title: 'x', sections: [
      { heading: 'A3. Academic Performance', body: 'table', flag: 'none' },
      { heading: 'B1. Pupil Experience', body: 'text', flag: 'green' },
      { heading: 'A2. Observations', body: 'obs', flag: 'none' },
    ] };
    const out = withTitles(body);
    expect(out.sections.map(s => s.paid)).toEqual([undefined, true, true]);
    expect(out.sections[0]).toEqual({ heading: 'A3. Academic Performance', body: 'table', flag: 'none', title: 'Academic Performance' });
    expect(out.sections[1]).toEqual({ heading: 'B1. Pupil Experience', body: 'text', flag: 'green', title: 'Pupil Experience', paid: true });
    expect('paid' in out.sections[0]).toBe(false);        // never paid: false (absent keeps the response small)
  });
});
