/**
 * Parent View (A8) — parser and year fallback, against real recorded pages.
 *
 * Regression for 2026-12-01: Ofsted changed the results markup from Google-chart URLs
 * (`chd=t:67,28,...`) to CSS-variable bars (`--percentage: 67`). The old parser found nothing, so
 * Parent View was blank for every state school; the lookup also stopped one cycle before the data
 * (the newest survey years start empty, real responses were four cycles back).
 *
 * Fixtures: __tests__/fixtures/parent-view/ — real "result-print" pages for Redriff Primary (URN 137648).
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { parseParentViewHtml, fetchParentView } from '../../govuk.js';

const __dir = dirname(fileURLToPath(import.meta.url));
const page = (name) => readFileSync(join(__dir, '..', 'fixtures', 'parent-view', name), 'utf8');
const DATA = page('137648-year14-2023-24.html');
const EMPTY_17 = page('137648-year17-2025-26-empty.html');
const EMPTY_18 = page('137648-year18-2026-27-empty.html');

describe('parseParentViewHtml', () => {
  test('reads the real 2023/24 page: response count, year and every metric', () => {
    expect(parseParentViewHtml(DATA)).toEqual({
      totalResponses: 112,
      academicYear: '2023/24',
      childHappy: 95,        // strongly agree 67 + agree 28
      childSafe: 93,         // 71 + 22
      wellBehaved: 91,       // 45 + 46
      bullyingHandled: 48,   // (7 + 8) of the 31% whose child WAS bullied; 69% answered "not been bullied"
      communication: 84,     // 46 + 38
      concernsHandled: 82,   // (39 + 22) of the 74% who raised concerns; 26% had not
      sendSupport: 69,       // 38 + 31 (question 7 mentions SEND AND "support"; must map to SEND, not generic support)
      rightSupport: 85,      // the "does well" / learn question
      wouldRecommend: 91,    // the Yes/No question: "Yes" 91
    });
  });

  test.each([['2025/26', EMPTY_17], ['2026/27', EMPTY_18]])('a new survey year with 0 responses (%s) is null, so the caller looks further back', (_y, html) => {
    expect(parseParentViewHtml(html)).toBeNull();
  });

  test.each([[null], [''], ['<html><body>No results</body></html>']])('garbage input %p is null, not a crash', (h) => {
    expect(parseParentViewHtml(h)).toBeNull();
  });

  test('the OLD markup (chart image URLs) is not silently accepted as data', () => {
    const old = '<a class="question-result" href="#">1. My child is happy</a><img src="https://chart.googleapis.com/chart?chd=t:67,28,4,1&cht=bhs">';
    expect(parseParentViewHtml(old)).toBeNull();
  });

  test('"does not apply" answers are excluded from the denominator; plain questions are not', () => {
    const q = (n, text, items, resp = 100) => `<li class="accordion"><h2 data-question="${n}">${n}. ${text}</h2><dl class="answer-graph">` +
      items.map(([l, p]) => `<div class="answer-graph__item"><dt class="answer-graph__label"> ${l} </dt><dd class="answer-graph__value"> ${p}% </dd></div>`).join('') +
      `</dl><span class="answers-figures">Figures based on ${resp} responses</span></li>`;
    const html = `<div>2024/25 <div class="field__label">Responses for year:</div> <div class="field__item">100</div></div><ul>` +
      q(1, 'My child is happy at this school.', [['Strongly agree', 60], ['Agree', 30], ['Disagree', 10]]) +
      q(4, 'My child has been bullied and the school dealt with it.', [['My child has not been bullied', 50], ['Strongly agree', 25], ['Agree', 15], ['Disagree', 10]]) +
      '</ul>';
    const r = parseParentViewHtml(html);
    expect(r.childHappy).toBe(90);          // 60 + 30 over 100
    expect(r.bullyingHandled).toBe(80);     // (25 + 15) of the 50% who were bullied
  });
});

describe('fetchParentView: newest survey year that has data', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });

  /** Replays the three-step lookup: URN → id (302), id → current year code (302), then the print page per year. */
  const replay = (latest, pagesByYear) => {
    const calls = [];
    global.fetch = async (url) => {
      url = String(url); calls.push(url);
      const redirect = (loc) => ({ status: 302, ok: false, headers: { get: (h) => (h.toLowerCase() === 'location' ? loc : null) }, text: async () => '' });
      if (/parent-view-results\/urn\/137648/.test(url)) return redirect('/parent-view-results/survey/result/24588/current');
      if (/result\/24588\/current/.test(url)) return redirect(`/parent-view-results/survey/result/24588/${latest}`);
      const m = url.match(/result-print\/24588\/(\d+)/);
      if (m) { const html = pagesByYear[m[1]] ?? EMPTY_17; return { ok: true, status: 200, text: async () => html }; }
      return { ok: false, status: 404, text: async () => '' };
    };
    return calls;
  };

  test('walks back past empty survey years to the one with data (four cycles back, as for Redriff)', async () => {
    const calls = replay(18, { 14: DATA });
    const r = await fetchParentView('137648');
    expect(r).toMatchObject({ totalResponses: 112, academicYear: '2023/24' });
    expect(calls.filter(u => u.includes('result-print')).length).toBeGreaterThanOrEqual(5);   // 18,17,16,15,14 were all considered
  });

  test('prefers the NEWEST year that has data when several do', async () => {
    replay(18, { 16: DATA.replace(/2023\/24/g, '2025/26'), 14: DATA });
    const r = await fetchParentView('137648');
    expect(r.academicYear).toBe('2025/26');
  });

  test('no data in any year → null, and the outcome is always-logged (govuk_parentview_empty)', async () => {
    replay(18, {});
    const realLog = console.log; const lines = [];
    console.log = (...a) => { lines.push(a.map(String).join(' ')); };
    let r; try { r = await fetchParentView('137648'); } finally { console.log = realLog; }
    expect(r).toBeNull();
    expect(lines.join('\n')).toContain('govuk_parentview_empty');
  });

  test('unknown URN (no redirect) → null without throwing', async () => {
    global.fetch = async () => ({ status: 200, ok: true, headers: { get: () => null }, text: async () => '' });
    expect(await fetchParentView('999999')).toBeNull();
  });
});
