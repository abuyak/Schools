/**
 * Independent schools, single-school answer: when ISI's live report cannot be read, the saved ISI result is used (grade and date, no report text, no link).
 * Why (owner, 2026-12-09): ISI's report pages returned 404 and its school pages 500, for everyone (including the owner's browser), so every
 * independent school in a single-school answer said "ISI inspection report not retrieved" although the grade was in sources/isi-judgments.json.
 */
import { getISIInspection, bundledISIInspection } from '../../independent.js';

const realFetch = globalThis.fetch;
const down = async () => new Response('Not Found', { status: 404, headers: { 'content-type': 'text/html' } });
let fetched;
beforeEach(() => { fetched = []; globalThis.fetch = async (u, ...rest) => { fetched.push(String(u)); return down(u, ...rest); }; });
afterEach(() => { globalThis.fetch = realFetch; });

describe('bundledISIInspection (saved data, matched by postcode)', () => {
  test('Caterham School: grade and date from the saved result, shaped like a parsed report, with NO report link', () => {
    const i = bundledISIInspection('125427', 'Caterham School', 'CR3 6YA');
    expect(i).not.toBeNull();
    expect(i.overall).toMatch(/^ISI: Excellent \(April 2019/);
    expect(i.date).toBe('April 2019');
    expect(i.reportUrl).toBeNull();                       // the saved link points at the page that is down
    expect(i.isIndependent).toBe(true);
    expect(i.fromBundle).toBe(true);
    expect(i.academicJudgment).toBe('Excellent');
    expect(i.personalJudgment).toBe('Excellent');
    expect(i.achievement).toBeNull();                     // the report text was not read, and nothing is made up
  });

  test('a school the saved data cannot place (wrong postcode, or a name that shares nothing): null, never another school\'s result', () => {
    expect(bundledISIInspection('1', 'Caterham School', 'ZZ9 9ZZ')).toBeNull();
    expect(bundledISIInspection('1', 'Totally Different Academy', 'CR3 6YA')).toBeNull();
    expect(bundledISIInspection('1', 'Caterham School', undefined)).toBeNull();
  });
});

describe('getISIInspection when ISI is down', () => {
  test('every live request fails: the answer still has the saved grade and date', async () => {
    const i = await getISIInspection('125427', 'Caterham School', 'CR3 6YA');
    expect(i).not.toBeNull();
    expect(i.fromBundle).toBe(true);
    expect(i.overall).toMatch(/^ISI: Excellent/);
    expect(i.reportUrl).toBeNull();
  }, 60_000);

  test('and without a postcode it cannot match safely, so it returns null as before (never a guess by name alone)', async () => {
    expect(await getISIInspection('125427', 'Caterham School')).toBeNull();
  }, 60_000);
});

describe('no link to a report page that is down', () => {
  test('the switch is off (turn it back on only when ISI\'s reports load again; the area-independents test pins the cell without a link)', async () => {
    const { ISI_REPORT_LINKS } = await import('../../isi-lookup.js');
    expect(ISI_REPORT_LINKS).toBe(false);
  });
});
