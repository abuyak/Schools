/**
 * Branch 3 B2 Crime & Safety from Police UK: month arithmetic, aggregation, honest failure, and what the page says.
 * No network: the API is replaced by a function.
 */
import { fetchCrimeSummary, renderCrimeSection, crimeModelBlock, monthsBefore, monthLabel, CATEGORY_LABELS } from '../../police-uk.js';

const crimes = (spec) => Object.entries(spec).flatMap(([category, n]) => Array.from({ length: n }, () => ({ category, month: '2026-09' })));
/** A fake API: last-updated 2026-09, and a crime list per month (or null to fail that month). */
const api = (perMonth, updated = '2026-09-01') => async (url) => {
  if (url.endsWith('/crime-last-updated')) return updated ? { date: updated } : null;
  const month = /date=(\d{4}-\d{2})/.exec(url)?.[1];
  return perMonth[month] === undefined ? null : perMonth[month];
};
const SIX = {
  '2026-04': crimes({ burglary: 10, 'violent-crime': 20 }), '2026-05': crimes({ burglary: 10, 'violent-crime': 30 }), '2026-06': crimes({ burglary: 20, 'violent-crime': 20 }),
  '2026-07': crimes({ 'violent-crime': 40, 'anti-social-behaviour': 10 }), '2026-08': crimes({ 'violent-crime': 30, 'anti-social-behaviour': 20 }), '2026-09': crimes({ 'violent-crime': 50, 'anti-social-behaviour': 10, burglary: 10 }),
};

describe('months', () => {
  test('monthsBefore crosses year ends', () => {
    expect(monthsBefore('2026-09', 0)).toBe('2026-09');
    expect(monthsBefore('2026-02', 3)).toBe('2025-11');
    expect(monthsBefore('2026-01', 1)).toBe('2025-12');
    expect(monthsBefore('2026-03', 12)).toBe('2025-03');
  });
  test('labels', () => { expect(monthLabel('2026-09')).toBe('Sep'); expect(monthLabel('2026-01', true)).toBe('Jan 2026'); });
});

describe('fetchCrimeSummary', () => {
  test('reads the latest available month and the five before it: seven requests, in parallel', async () => {
    const urls = [];
    const fetchJson = async (u) => { urls.push(u); return api(SIX)(u); };
    const c = await fetchCrimeSummary(51.5, -0.04, { fetchJson });
    expect(urls).toHaveLength(7);
    expect(urls[0]).toBe('https://data.police.uk/api/crime-last-updated');
    expect(urls.slice(1).map(u => /date=(\d{4}-\d{2})/.exec(u)[1])).toEqual(['2026-09', '2026-08', '2026-07', '2026-06', '2026-05', '2026-04']);
    expect(urls[1]).toContain('lat=51.5&lng=-0.04');
    expect(c.latest).toBe('2026-09');
  });
  test('categories and the total cover the newest THREE months; monthly totals cover all six, oldest first', async () => {
    const c = await fetchCrimeSummary(51.5, -0.04, { fetchJson: api(SIX) });
    expect(c.monthsShown).toEqual(['2026-07', '2026-08', '2026-09']);
    expect(c.categories).toEqual({ 'violent-crime': 120, 'anti-social-behaviour': 40, burglary: 10 });
    expect(c.total).toBe(170);
    expect(c.months.map(m => [m.month, m.total])).toEqual([['2026-04', 30], ['2026-05', 40], ['2026-06', 40], ['2026-07', 50], ['2026-08', 50], ['2026-09', 70]]);
  });
  test('one month failing (an area over the API cap) is skipped: the newest months that answered are used, and the gap is recorded', async () => {
    const c = await fetchCrimeSummary(51.5, -0.04, { fetchJson: api({ ...SIX, '2026-09': undefined }) });
    expect(c.failedMonths).toEqual(['2026-09']);
    expect(c.monthsShown).toEqual(['2026-06', '2026-07', '2026-08']);
  });
  test('too few months answering → null (could not be retrieved), never a partial picture presented as complete', async () => {
    const fewer = { '2026-09': SIX['2026-09'], '2026-08': SIX['2026-08'] };
    expect(await fetchCrimeSummary(51.5, -0.04, { fetchJson: api(fewer) })).toBeNull();
  });
  test('no last-updated date → null', async () => { expect(await fetchCrimeSummary(51.5, -0.04, { fetchJson: api(SIX, null) })).toBeNull(); });
  test('every month answering with an empty list → status "empty" (an area with no records, or Scotland), distinct from null', async () => {
    const empty = Object.fromEntries(Object.keys(SIX).map(k => [k, []]));
    expect((await fetchCrimeSummary(51.5, -0.04, { fetchJson: api(empty) })).status).toBe('empty');
  });
});

describe('the section', () => {
  let c; beforeAll(async () => { c = await fetchCrimeSummary(51.5, -0.04, { fetchJson: api(SIX) }); });
  const body = () => renderCrimeSection(c, 'SE16 5LQ');

  test('a category table, biggest first, with a share and a total row', () => {
    const rows = body().split('\n').filter(l => l.startsWith('|'));
    expect(rows[0]).toBe('| Category | Crimes | Share |');
    expect(rows[2]).toBe('| Violence and sexual offences | 120 | 71% |');
    expect(rows[3]).toBe('| Anti-social behaviour | 40 | 24% |');
    expect(rows.at(-1)).toBe('| **All recorded crime** | **170** | 100% |');
  });
  test('says where and when', () => { expect(body()).toMatch(/^Crimes recorded by the police within about a mile of SE16 5LQ, Jul–Sep 2026 \(3 months\)\./); });
  test('month by month, with the change from the first to the last month', () => {
    expect(body()).toContain('Last 6 months, month by month: Apr 30 · May 40 · Jun 40 · Jul 50 · Aug 50 · Sep 70 (+133% from Apr to Sep).');
  });
  test('more than eight categories: the small ones are rolled into "All other categories"', () => {
    const many = { ...c, categories: Object.fromEntries(Object.keys(CATEGORY_LABELS).map((k, i) => [k, 100 - i])), total: 0 };
    many.total = Object.values(many.categories).reduce((a, b) => a + b, 0);
    const rows = renderCrimeSection(many).split('\n').filter(l => l.startsWith('| ') && !l.startsWith('| Category'));
    expect(rows).toHaveLength(8 + 1 + 1);                                         // top 8, rest, total
    expect(rows.some(l => l.startsWith('| All other categories'))).toBe(true);
  });
  test('an unknown category still gets a readable label', () => {
    const odd = { ...c, categories: { 'brand-new-crime': 5 }, total: 5 };
    expect(renderCrimeSection(odd)).toContain('| Brand new crime | 5 | 100% |');
  });
  test('HONEST about what the numbers are: counts not rates, busy areas, no comparison, anonymised, lag, coverage', () => {
    const t = body();
    for (const phrase of ['counts, not rates', 'busy, central or nightlife area', 'no per-head rate or comparison', 'nearest anonymised street point', 'two months behind', 'England, Wales and Northern Ireland']) expect(t).toContain(phrase);
  });
  test('null → "could not be retrieved" (and never reads as "no crime")', () => {
    const t = renderCrimeSection(null);
    expect(t).toMatch(/could not be retrieved/);
    expect(t).not.toMatch(/no crimes/i);
  });
  test('empty → says no records and mentions Scotland', async () => {
    const e = await fetchCrimeSummary(51.5, -0.04, { fetchJson: api(Object.fromEntries(Object.keys(SIX).map(k => [k, []]))) });
    expect(renderCrimeSection(e, 'EH1 1AA')).toMatch(/recorded no crimes within about a mile of EH1 1AA.*does not cover Scotland/);
  });
});

describe('what the model is told', () => {
  test('the facts, and an instruction not to call the area safe or unsafe or claim anything else', async () => {
    const c = await fetchCrimeSummary(51.5, -0.04, { fetchJson: api(SIX) });
    const t = crimeModelBlock(c);
    expect(t).toContain('170 crimes recorded within about a mile in 2026-07 to 2026-09');
    expect(t).toContain('Violence and sexual offences 71%');
    expect(t).toMatch(/COUNTS, not rates/);
    expect(t).toMatch(/do not call the area safe or unsafe on this alone, and make no other claim about crime/);
  });
  test('no data → told to make no claim at all', () => { expect(crimeModelBlock(null)).toMatch(/No crime data was retrieved\. Do not make any claim about crime or safety\./); });
});
