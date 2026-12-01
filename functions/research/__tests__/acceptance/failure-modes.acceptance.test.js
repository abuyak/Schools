/**
 * ACCEPTANCE — failure modes: what the user sees when something upstream goes wrong.
 *
 * Same harness as pipeline.acceptance.test.js (real handler + real govuk.js, recorded government HTTP, scripted
 * model), with one thing broken per test: a model call returns an error or garbage, or a government source is down.
 *
 * Good behaviour is asserted. Three behaviours are poor and are pinned as EXPECTED FAILURES (`test.failing`,
 * TECH_DEBT TD-029): each states the behaviour we want and passes only while the defect exists, so fixing the
 * code makes Jest fail the test and tells you to remove `.failing`. They are not skipped.
 */
import { runScenario } from '../support/run-scenario.js';

const SLOW = 120_000;
const A_SECTIONS = /^A[1-7]\./;
const partA = (body) => (body.sections ?? []).filter(s => A_SECTIONS.test(s.heading));

describe('model call 1 (the header) fails', () => {
  test('HTTP 429 → a clear "rate-limited, try again" response, not a crash', async () => {
    const r = await runScenario('b1-redriff-primary', { model: { quickTake: 429 } });
    expect(r.statusCode).toBe(429);
    expect(r.body).toMatchObject({ status: 'upstream_error', httpStatus: 429, title: 'Research provider error' });
    expect(r.body.summary).toMatch(/rate-limiting/i);
    expect(r.modelCalls).toEqual(['call1']);                       // call 2 is not attempted
    expect(r.logs.some(l => l.event === 'qt1_error' && l.status === 429)).toBe(true);
  }, SLOW);

  test('output that is not JSON → 502 "unexpected format"', async () => {
    const r = await runScenario('b1-redriff-primary', { model: { quickTake: 'malformed' } });
    expect(r.statusCode).toBe(502);
    expect(r.body.status).toBe('upstream_invalid_format');
  }, SLOW);
});

describe('model call 2 (the section assessments) fails', () => {
  test('Branch 1, HTTP 500 → a PARTIAL report: header and all server-rendered Part A tables are still returned', async () => {
    const r = await runScenario('b1-redriff-primary', { model: { analysis: 500 } });
    expect(r.statusCode).toBe(200);
    expect(r.body.status).toBe('partial');
    expect(r.body).toMatchObject({ title: 'Scripted title', summary: 'Scripted summary.' });
    expect(partA(r.body).length).toBeGreaterThanOrEqual(5);        // A1 … A7 tables survive
    expect(r.logs.some(l => l.event === 'research_request' && l.status === 'upstream_error')).toBe(true);
  }, SLOW);

  test('Branch 4 (single call), HTTP 500 → 500 with a plain message', async () => {
    const r = await runScenario('b4-southwark-backup', { model: { analysis: 500 } });
    expect(r.statusCode).toBe(500);
    expect(r.body).toMatchObject({ status: 'upstream_error', httpStatus: 500 });
  }, SLOW);

  // KNOWN DEFECT (TD-029): Branch 2 drops every server-rendered comparison table when call 2 fails (1 section, status
  // "degraded"), where Branch 1 returns them as a partial report. The tables need no model, and a paywall will need
  // them available independently of call 2.
  test.failing('Branch 2, HTTP 429 → the Part A comparison tables are still returned (as in Branch 1)', async () => {
    const r = await runScenario('b2-caterham-vs-ucs', { model: { analysis: 429 } });
    expect(partA(r.body).length).toBeGreaterThanOrEqual(3);
  }, SLOW);

  // KNOWN DEFECT (TD-029): Branch 1 reports a response whose call-2 text is not JSON as "completed" with only the
  // sections it already had; a call-2 HTTP error correctly gives "partial". The user is not told Parts B and C are missing.
  test.failing('Branch 1, unparseable analysis → reported as partial, not completed', async () => {
    const r = await runScenario('b1-redriff-primary', { model: { analysis: 'malformed' } });
    expect(r.body.status).toBe('partial');
  }, SLOW);
});

describe('a government source is down', () => {
  const eesDown = (e) => (/api\.education\.gov\.uk/.test(e.url) ? { ...e, status: 503, blob: undefined } : null);

  test('EES API 503 → the report still completes, says there is no performance data, and the cause is always logged', async () => {
    const r = await runScenario('b1-redriff-primary', { override: eesDown });
    expect(r.body.status).toBe('completed');
    expect(r.manifests[0]).toMatchObject({ identity: true, ofsted: true, performance: false });
    const events = r.logs.map(l => l.event);
    expect(events).toContain('govuk_perf_fail');                   // the signal that was missing during the Part A outage
    expect(events).toContain('govuk_perf_no_data');
    const a3 = r.body.sections.find(s => /^A3\. Academic/.test(s.heading));
    expect(a3.body).toMatch(/No performance data available/i);
    expect(partA(r.body).length).toBeGreaterThanOrEqual(5);        // the other tables are unaffected
  }, SLOW);

  test('Ofsted down → the school still resolves and the report completes', async () => {
    const r = await runScenario('b1-redriff-primary', { override: (e) => (/ofsted\.gov\.uk/.test(e.url) && !/parentview/.test(e.url) ? { ...e, status: 503, blob: undefined } : null) });
    expect(r.body.status).toBe('completed');
    expect(r.manifests[0]).toMatchObject({ identity: true, ofsted: false });
  }, SLOW);
});

describe('the school cannot be found', () => {
  test('the miss is visible in the structured log (identity: false, urn: null)', async () => {
    const r = await runScenario('b1-unknown-school');
    expect(r.manifests[0]).toMatchObject({ identity: false, urn: null, performance: false, ofsted: false });
  }, SLOW);

  // KNOWN DEFECT (TD-029): an unresolvable school gets a full-looking report: every table filled with "—" and an A1
  // that reads "This is —, the subject of this report." Nothing tells the user the school was not found. The product
  // decision (a "we couldn't find that school" response? ask them to check the name?) is the owner's; the test states
  // the minimum: the response must say so.
  test.failing('the response tells the user the school was not found', async () => {
    const r = await runScenario('b1-unknown-school');
    const text = `${r.body.status} ${r.body.summary} ${r.body.title}`.toLowerCase();
    expect(text).toMatch(/not found|couldn.t find|could not find|no school/);
  }, SLOW);
});
