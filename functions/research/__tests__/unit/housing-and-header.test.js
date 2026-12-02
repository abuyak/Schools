/**
 * B3 Housing figures, the C1 rating alignment, the header's Reality check layout and the code-written C4 sources.
 */
import { summarisePricePaid, renderPartBArea } from '../../govuk.js';
import { alignC1Ratings, summaryWithRealityCheck, realityCheckLines, realityCheck, branch3Sources, assessArea, areaScorecard, restrictionsOf } from '../../area-schools.js';

const sale = (price, type) => ({ pricePaid: price, propertyType: { prefLabel: [{ _value: type }] } });
const page = (...sales) => ({ result: { items: sales } });

describe('summarisePricePaid: what the numbers are', () => {
  // 7 flats, 3 terraced: all-types median is the middle of ALL ten sales
  const flats = [400, 420, 440, 450, 450, 460, 480].map(k => sale(k * 1000, 'flat-maisonette'));
  const terraced = [700, 740, 780].map(k => sale(k * 1000, 'terraced'));
  const r = summarisePricePaid([page(...flats.slice(0, 4)), page(...flats.slice(4), ...terraced)], 2);

  test('"all types" is the median of ALL sales, not an average of the type medians', () => {
    // sorted: 400 420 440 450 450 460 480 700 740 780 -> middle two are 450 and 460 -> 455
    expect(r.medianAllTypes).toBe('£455,000');
    expect(r.byType['Flat / Maisonette']).toBe('£450,000');
    expect(r.byType.Terraced).toBe('£740,000');
  });
  test('an EVEN number of sales: the median is the average of the two middle sales (it used to take the upper one)', () => {
    expect(summarisePricePaid([page(...[100, 200, 300, 400, 500, 600].map(k => sale(k, 'terraced')))]).medianAllTypes).toBe('£350');
    expect(summarisePricePaid([page(...[100, 200, 300, 400, 500].map(k => sale(k, 'terraced')))]).medianAllTypes).toBe('£300');
  });
  test('counts per type are kept, so the page can say how many sales each figure rests on', () => {
    expect(r.totalTransactions).toBe(10);
    expect(r.byTypeCounts).toEqual({ 'Flat / Maisonette': 7, Terraced: 3 });
  });
  test('fewer than five sales → null (not enough to say anything)', () => { expect(summarisePricePaid([page(sale(1, 'flat'), sale(2, 'flat'))])).toBeNull(); });
  test('a postcode that returns exactly 100 sales is flagged as possibly truncated (we read one page of 100)', () => {
    const full = page(...Array.from({ length: 100 }, (_, i) => sale(300000 + i, 'flat')));
    expect(summarisePricePaid([full, page(sale(1, 'flat'))]).truncatedPostcodes).toBe(1);
    expect(summarisePricePaid([page(...Array.from({ length: 99 }, (_, i) => sale(300000 + i, 'flat')))]).truncatedPostcodes).toBe(0);
  });
});

describe('B3 as the reader sees it', () => {
  const area = (pp) => ({ postcode: 'SE16 5LQ', pricePaid: pp });
  const b3 = (pp) => renderPartBArea(area(pp)).find(s => s.heading === 'B3. Housing').body;
  const pp = { radiusM: 800, yearsBack: 5, totalTransactions: 119, medianAllTypes: '£450,000', byType: { 'Flat / Maisonette': '£450,000', Terraced: '£740,000' }, byTypeCounts: { 'Flat / Maisonette': 98, Terraced: 8 }, truncatedPostcodes: 0 };

  test('a table with the median, the NUMBER of sales and the share for each type', () => {
    const t = b3(pp);
    expect(t).toContain('| Property type | Median price | Sales | Share of sales |');
    expect(t).toContain('| All sales | £450,000 | 119 | 100% |');
    expect(t).toContain('| Flat / Maisonette | £450,000 | 98 | 82% |');
  });
  test('a type with under ten sales is marked as a rough guide', () => { expect(b3(pp)).toContain('| Terraced | £740,000 (few sales) | 8 | 7% |'); });
  test('it EXPLAINS why "all sales" sits near the flat price (82% of sales are flats), and that it is not an average of the types', () => {
    const t = b3(pp);
    expect(t).toMatch(/"All sales" is the middle price across every sale, not an average of the types below it: flat \/ maisonette are 82% of sales here, so it sits close to their price/);
    expect(t).toMatch(/A type with fewer than 10 sales is only a rough guide/);
  });
  test('no dominant type → no such sentence', () => {
    const even = { ...pp, byType: { 'Flat / Maisonette': '£450,000', Terraced: '£740,000' }, byTypeCounts: { 'Flat / Maisonette': 60, Terraced: 59 } };
    expect(b3(even)).not.toMatch(/sits close to their price/);
  });
  test('truncation is stated, not hidden', () => {
    expect(b3({ ...pp, truncatedPostcodes: 2 })).toMatch(/2 postcodes had 100 or more sales and only the first 100 of each were read/);
    expect(b3(pp)).not.toMatch(/only the first 100/);
  });
  test('no data → "Not retrieved"', () => { expect(b3(null)).toContain('_Not retrieved_'); });
});

describe('C1: the computed ratings win, so the colour-coded table agrees with the header', () => {
  const sc = [{ dimension: 'State primary depth', rating: 'strong' }, { dimension: 'State secondary depth', rating: 'mixed' }, { dimension: 'Access realism (secondary)', rating: 'mixed' }, { dimension: 'Evidence quality', rating: 'weak' }, { dimension: 'Private options', rating: 'weak' }];
  const model = '| Dimension | Rating | Note |\n|---|---:|---|\n| State primary depth | Good | x |\n| State secondary depth | Good | The secondary offer is usable. |\n| Private options | Strong | y |\n| Access realism | Strong | z |\n| Fallback strength | Good | model only |\n| Commute practicality | Good | model only |';
  const out = alignC1Ratings(model, sc).split('\n');
  test('rows that match a computed dimension get the computed rating; the note is kept', () => {
    expect(out).toContain('| State primary depth | Strong | x |');
    expect(out).toContain('| State secondary depth | Mixed | The secondary offer is usable. |');
    expect(out).toContain('| Private options | Weak | y |');
  });
  test('"Access realism" matches the computed "Access realism (secondary)"', () => { expect(out).toContain('| Access realism | Mixed | z |'); });
  test('the model\'s other dimensions, the header and the separator are left alone', () => {
    expect(out).toContain('| Fallback strength | Good | model only |');
    expect(out[0]).toBe('| Dimension | Rating | Note |');
    expect(out[1]).toBe('|---|---:|---|');
  });
  test('malformed rows (no trailing pipe, as the model really wrote them) are handled', () => {
    const bad = '| Dimension | Rating | Note |\n|---|---:|---|\n| State secondary depth | Good | The best nearby options are restricted.\n| Private options | Good | Few.';
    const fixed = alignC1Ratings(bad, sc).split('\n');
    expect(fixed[2]).toBe('| State secondary depth | Mixed | The best nearby options are restricted. |');
    expect(fixed[3]).toBe('| Private options | Weak | Few. |');
  });
  test('non-table text is untouched', () => { expect(alignC1Ratings('Some words.\n\nMore.', sc)).toBe('Some words.\n\nMore.'); });
});

describe('the header: a verdict, a blank line, then a BULLETED reality check', () => {
  const rows = [
    ...['A', 'B', 'C', 'D'].map(n => ({ name: `${n} Primary`, group: 'primary', walk: { minutes: 8 }, straightMi: 0.3, restrictions: [], ofsted: { basis: 'overall' }, bands: { overall: 'strong', basis: 'both' } })),
    { name: 'Bacon', group: 'secondary', walk: { minutes: 20 }, straightMi: 0.8, restrictions: restrictionsOf({ name: 'Bacon' }), ofsted: { basis: 'overall' }, bands: { overall: 'good', basis: 'both' } },
  ];
  const a = assessArea(rows);
  test('three lines: primary, secondary, evidence', () => {
    const lines = realityCheckLines(a);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^4 of 4 state primaries within a mile/);
    expect(lines[1]).toMatch(/^For secondary the picture is thinner/);
    expect(lines[2]).toMatch(/^Only \d+ of \d+ state schools have a graded Ofsted inspection/);
    expect(realityCheck(a)).toBe(lines.join(' '));
  });
  test('layout: the model\'s lead paragraph, a blank line, a bold heading, then one bullet per line', () => {
    const s = summaryWithRealityCheck('SE16 is fine for primary.', a);
    const parts = s.split('\n\n');
    expect(parts[0]).toBe('SE16 is fine for primary.');
    expect(parts[1].split('\n')[0]).toBe('**Reality check**');
    expect(parts[1].split('\n').slice(1).every(l => l.startsWith('- '))).toBe(true);
    expect(parts[1].split('\n')).toHaveLength(4);
  });
  test('no model summary → just the reality check (no leading blank lines)', () => {
    expect(summaryWithRealityCheck('', a).startsWith('**Reality check**')).toBe(true);
    expect(summaryWithRealityCheck(undefined, a).startsWith('**Reality check**')).toBe(true);
  });
  test('the scorecard is unchanged by all this', () => { expect(areaScorecard(a)).toHaveLength(5); });
});

describe('C4: sources written by code, honest about what was and was not used', () => {
  const all = { crime: true, census: true, imd: true, income: true, pricePaid: true, stations: true };
  test('every government source that fed a table is listed with a real link', () => {
    const t = branch3Sources(all);
    for (const name of ['Get Information About Schools', 'Ofsted inspection reports', 'DfE Explore Education Statistics', 'Police UK', 'Census 2021 via Nomis', 'Indices of Multiple Deprivation', 'ONS small area income estimates', 'HM Land Registry Price Paid Data', 'NaPTAN', 'OpenStreetMap routing']) expect(t).toContain(name);
    expect([...t.matchAll(/\]\((https:\/\/[^)]+)\)/g)].length).toBe(10);
  });
  test('a source that returned nothing is NOT listed as used', () => {
    const t = branch3Sources({ crime: false, census: true });
    expect(t).not.toContain('Police UK'); expect(t).not.toContain('HM Land Registry'); expect(t).toContain('Census 2021 via Nomis');
  });
  test('with no web research, it says so and says admissions were not checked; with some, it points at the list', () => {
    expect(branch3Sources(all, { hasSecondary: false })).toMatch(/Secondary Sources:\*\* none\. The AI retrieved no web pages for this answer, so admissions rules were NOT checked/);
    expect(branch3Sources(all, { hasSecondary: true })).toMatch(/web pages the AI retrieved while checking admissions/);
  });
  test('web research switched OFF: it says so and sends the reader to each school\'s own admissions policy', () => {
    const t = branch3Sources(all, { hasSecondary: false, webResearch: false });
    expect(t).toMatch(/Secondary Sources:\*\* none\. Web research is switched off for this report, so admissions rules are NOT checked here/);
    expect(t).not.toMatch(/The AI retrieved no web pages/);
  });
  test('it never contains a made-up school website', () => { expect(branch3Sources(all)).not.toMatch(/primary\.org|\.sch\.uk|\.org\.uk\/\)/); });
});
