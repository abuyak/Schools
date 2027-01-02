/**
 * LIVE CONTRACT TESTS — the remaining government sources (seam 3 in docs/architecture.html).
 * The EES API / GIAS-detail checks live in ees.contract.test.js; this file covers everything else
 * govuk.js depends on, one describe per upstream so a failure names the source.
 *
 * Each test calls the real production function with a known school, so it proves both that the endpoint
 * is reachable AND that our parser still understands what it returns. (Both failure modes have already
 * happened silently: DfE CSV redirect, Parent View markup change, Crystal Roof 405.)
 *
 * Test schools: 137648 Redriff Primary (state primary, SE16 5LQ), 145217 Reigate School (state secondary),
 * 125427 Caterham School (independent, CR3 6YA).
 *
 * Run: npm run test:contract   (CI: job `contract`, daily + every push/PR).
 * Behind a proxy use NODE_USE_ENV_PROXY=1 (Node >= 22.21).
 */
import { lookupSchoolURN, getOfstedData, fetchParentView, getFinancialData, getAreaData, financeOutageReason } from '../../govuk.js';
import { getISIInspection } from '../../independent.js';
import { attendancePageUrl, parseAttendancePage } from '../../attendance.js';

const T = 90_000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const num = (x) => Number(String(x).replace(/[£,%\s]/g, ''));

describe('GIAS school search (name → URN)', () => {
  test('a state school resolves to the right URN', async () => {
    const s = await lookupSchoolURN('Redriff Primary School', ['se16']);
    expect(s).toMatchObject({ urn: '137648', isIndependent: false });
    expect(s.postcode).toMatch(/^se16/);
  }, T);

  test('an independent school resolves and is flagged independent', async () => {
    const s = await lookupSchoolURN('Caterham School', ['cr3']);
    expect(s).toMatchObject({ urn: '125427', isIndependent: true });
  }, T);
});

describe('Ofsted inspection page and report', () => {
  test('Redriff: overall grade, date, report link and the parsed report narrative', async () => {
    const o = await getOfstedData('137648');
    expect(o).not.toBeNull();
    expect(o.overall).toMatch(/\w/);
    expect(o.date).toMatch(/\d{4}/);
    expect(o.reportUrl).toMatch(/^https:\/\/(files|reports)\.ofsted\.gov\.uk/);
    expect(String(o.pupilExperience ?? '').length).toBeGreaterThan(100);   // PDF fetched and parsed, not just the page
  }, T);
});

describe('Ofsted Parent View (A8)', () => {
  test('a state school returns real survey results from the newest year that has data', async () => {
    const pv = await fetchParentView('137648');
    expect(pv).not.toBeNull();   // null = markup changed again, or the look-back window no longer reaches the data
    expect(pv.totalResponses).toBeGreaterThan(0);
    for (const k of ['childHappy', 'childSafe', 'wellBehaved', 'wouldRecommend']) {
      expect(pv[k]).toBeGreaterThanOrEqual(0);
      expect(pv[k]).toBeLessThanOrEqual(100);
    }
    expect(pv.academicYear).toMatch(/^20\d{2}\/\d{2}$/);
  }, T);
});

describe('FBIT — school financial benchmarking', () => {
  test('a state secondary returns spend per pupil and spending categories', async () => {
    const f = await getFinancialData('145217');
    // The DfE closes this service for the holidays (a 200 page saying so). That is INCONCLUSIVE, not a break: anything else still fails.
    if (f === null) {
      const page = await (await fetch('https://financial-benchmarking-and-insights-tool.education.gov.uk/school/145217', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) })).text();
      const outage = financeOutageReason(page);
      if (outage) { console.warn(`[contract] INCONCLUSIVE: the DfE Financial Benchmarking and Insights Tool ${outage}. Spend per pupil and spending categories were NOT verified in this run.`); return; }
    }
    expect(f).not.toBeNull();
    expect(f.totalSpendPerPupil).toMatch(/£[\d,]+/);
    expect(Object.keys(f.spendingCategories ?? {}).length).toBeGreaterThan(3);
  }, T);
});

describe('ISI — independent school inspection', () => {
  test('Caterham: grade, date and a report link, from the bundled index plus the live PDF', async () => {
    const i = await getISIInspection('125427', 'Caterham School', 'CR3 6YA');
    expect(i).not.toBeNull();
    expect(i.overall).toMatch(/^ISI:/);
    expect(i.date).toMatch(/\d{4}/);
    if (i.fromBundle) {
      // ISI's report pages were down on 2026-12-09 (reports.isi.net 404, school pages 500). The answer then carries the saved grade and date and no link;
      // that is correct behaviour, so the check passes, but it says so, because the live report was NOT read.
      console.warn('ISI live reports unavailable: the saved ISI result was used (no report text, no link).');
      expect(i.reportUrl).toBeNull();
    } else {
      expect(i.reportUrl).toMatch(/^https:\/\/reports\.isi\.net\//);
    }
  }, T);
});

describe('Area data (A7 / Branch 3 Part B)', () => {
  let area;
  beforeAll(async () => { area = await getAreaData('SE16 5LQ'); }, T);

  test('postcodes.io: local authority, LSOA/MSOA and coordinates', () => {
    expect(area).not.toBeNull();
    expect(area.laCode).toMatch(/^E\d{8}$/);
    expect(area.lsoa).toMatch(/^E01\d+/);
    expect(area.msoa).toMatch(/^E02\d+/);
    expect(area.lat).toBeGreaterThan(51);
    expect(area.lat).toBeLessThan(52);
  });

  test('findthatpostcode: Index of Multiple Deprivation decile and score', () => {
    expect(area.imd).toBeTruthy();
    expect(area.imd.imdDecile).toBeGreaterThanOrEqual(1);
    expect(area.imd.imdDecile).toBeLessThanOrEqual(10);
    expect(typeof area.imd.imdScore).toBe('number');
  });

  test('ONS small-area income estimates: net household income', () => {
    expect(area.income).toBeTruthy();
    expect(num(area.income.netAnnualHouseholdIncome)).toBeGreaterThan(10_000);
    expect(num(area.income.netAnnualHouseholdIncome)).toBeLessThan(200_000);
  });

  test('Nomis census: ethnicity breakdown', () => {
    expect(Object.keys(area.ethnicity ?? {}).length).toBeGreaterThan(3);
  });

  // Land Registry answers an nginx 403 to this sandbox and to GitHub's runners (US), but the Lambda in
  // eu-west-2 (London) is served: production shows prices. It appears to reject non-UK addresses, so CI
  // cannot verify this source. A 403 is therefore reported as INCONCLUSIVE with a visible warning; any
  // other failure (empty result, parse error, a different status) still fails. Run this locally from a UK
  // address, or verify via the deployed Lambda, to actually exercise it. Tracked in TECH_DEBT (TD-028).
  test('HM Land Registry price paid: median price within ~800m (inconclusive from non-UK IPs)', async () => {
    if (!area.pricePaid) {
      const probe = await fetch('https://landregistry.data.gov.uk/data/ppi/transaction-record.json?propertyAddress.postcode=SE16%205H&_pageSize=1',
        { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) }).catch(() => null);
      if (probe?.status === 403) {
        console.warn('[contract] INCONCLUSIVE: Land Registry answered 403 to this IP (appears to reject non-UK addresses). Price-paid fetching and parsing were NOT verified in this run.');
        return;
      }
    }
    expect(area.pricePaid).toBeTruthy();
    expect(num(area.pricePaid.medianAllTypes)).toBeGreaterThan(100_000);
  }, T);

  // KNOWN BREAK (TD-001 / TD-028): crystalroof.co.uk/data-api now answers 405, so the gross household
  // income and "degree-level qualifications" rows are blank in production. Expected to fail until the
  // Nomis replacement lands; when it does Jest reports this test as failing-to-fail — delete `.failing`.
  test.failing('Crystal Roof (temporary source): gross household income and qualifications', () => {
    expect(area.crystalRoof).toBeTruthy();
    expect(num(area.crystalRoof.income.meanAnnualHouseholdIncome)).toBeGreaterThan(10_000);
  });
});

describe('Find and compare: school attendance (attendance.js)', () => {
  test('Redriff: the live page still parses into school, local authority and England figures', async () => {
    const res = await fetch(attendancePageUrl('137648'), { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) });
    expect(res.status).toBe(200);
    const att = parseAttendancePage(await res.text());
    expect(att).not.toBeNull();                       // null = the page layout changed, or the service is unavailable
    expect(att.academicYear).toMatch(/^20\d{2}\/\d{2}$/);
    expect(att.attendance.school).toBeGreaterThan(80);
    expect(att.attendance.school).toBeLessThanOrEqual(100);
    expect(att.attendance.england).toBeGreaterThan(80);
    expect(att.persistent.school).toBeGreaterThanOrEqual(0);
  }, T);
});

