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

  // Fixed 2026-12-02 (was TD-029: reported "completed" with Parts B and C silently missing). The research call is asked once more, then the
  // answer says plainly that Parts B and C are missing.
  test('Branch 1, unparseable analysis → partial (with a warning), not completed, after one retry', async () => {
    const r = await runScenario('b1-redriff-primary', { model: { analysis: 'malformed' } });
    expect(r.body.status).toBe('partial');
    expect(r.body._warning).toMatch(/Part B and Part C came back incomplete/);
    expect(r.modelCalls.filter(c => c === 'call2')).toHaveLength(2);                    // asked, then asked once more
    expect(r.logs.filter(l => l.event === 'call2_missing_parts').map(l => l.attempt)).toEqual([1, 2]);
    expect(r.body.sections.some(s => /^A1\./.test(s.heading))).toBe(true);               // Part A (the official record) is still returned
    expect(r.body.sections.some(s => /^[BC]\d/.test(s.heading))).toBe(false);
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

  test('only the school census is down → exam data and destinations are unaffected; the cause is logged; intake falls back to a dash, not a zero', async () => {
    const censusDown = (e) => (/api\.education\.gov\.uk/.test(e.url) && /019e7403-4523/.test(e.url) ? { ...e, status: 503, blob: undefined } : null);
    const r = await runScenario('b1-reigate-secondary', { override: censusDown });
    expect(r.body.status).toBe('completed');
    expect(r.manifests[0]).toMatchObject({ identity: true, performance: true });
    expect(r.logs.find(l => l.event === 'govuk_perf_fail' && l.dataset === 'CENSUS')).toBeTruthy();
    const a3 = r.body.sections.find(s => /^A3\. Academic/.test(s.heading)).body;
    expect(a3).toContain('**Post-16 destinations (2024 leavers)**');                       // destinations still there
    const a4 = r.body.sections.find(s => /^A4\. Intake/.test(s.heading)).body;
    expect(a4).not.toMatch(/Pupils on roll \| 1252/);                                      // no census → no roll, and no invented number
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

  // Was a KNOWN DEFECT (TD-029): an unresolvable school got a full-looking report of "—" cells, and the model, given no
  // data, invented a school ("I'm treating this as Dunmow St Mary's Primary School"). Now the response says so and the model is not called.
  test('the response tells the user the school was not found, and the model is not asked to write about it', async () => {
    const r = await runScenario('b1-unknown-school');
    expect(r.body.status).toBe('school_not_found');
    expect(r.body.title).toMatch(/couldn.t find that school/i);
    expect(r.body.summary).toMatch(/Zzqx Vwrp Academy/);
    expect(r.body.sections.map(x => x.heading)).toEqual(['What to try']);
    expect(r.modelPayloads).toHaveLength(0);
    expect(r.logs.find(l => l.event === 'research_request')).toMatchObject({ status: 'school_not_found' });
  }, SLOW);

  test('the register not answering says so (not "no such school") and still calls no model', async () => {
    const r = await runScenario('b1-redriff-primary', { override: (e) => (/get-information-schools/.test(e.url) ? { ...e, status: 503, blob: undefined } : null) });
    expect(r.body.status).toBe('school_not_found');
    expect(r.body.reason).toBe('register_unavailable');
    expect(r.body.title).toMatch(/can.t check that school right now/i);
    expect(r.modelPayloads).toHaveLength(0);
  }, SLOW);

  test('Branch 2 with neither school found says so and calls no model', async () => {
    const r = await runScenario('b2-caterham-vs-ucs', { override: (e) => (/get-information-schools/.test(e.url) ? { ...e, status: 503, blob: undefined } : null) });
    expect(r.body.status).toBe('school_not_found');
    expect(r.modelPayloads).toHaveLength(0);
  }, SLOW);
});

describe('Branch 2: the SECOND school does not resolve in the government register (GIAS)', () => {
  const UCS_SEARCH = /TextSearchModel\.Text=University%20College%20School&/;

  test('a hiccup that clears: the unresolved school gets a second go on its own, and the column fills', async () => {
    let calls = 0;
    const r = await runScenario('b2-caterham-vs-ucs', { override: (e) => (UCS_SEARCH.test(e.url) && calls++ < 3 ? { ...e, status: 503, blob: undefined } : null) });
    expect(r.manifests.map(m => m.identity)).toEqual([true, true]);
    expect(r.manifests[1]).toMatchObject({ urn: '100065', identity: true });
    const events = r.logs.map(l => l.event);
    expect(events).toContain('govuk_gias_second_chance');
    expect(r.logs.find(l => l.event === 'govuk_gias_second_chance_result')).toMatchObject({ resolved: true });
    expect(r.body.sections.find(s => /^A1\./.test(s.heading)).body).not.toContain('could not be matched');
  }, SLOW);

  test('a school that really cannot be found: the report completes and A1 says so, in words', async () => {
    const r = await runScenario('b2-caterham-vs-ucs', { override: (e) => (UCS_SEARCH.test(e.url) ? { ...e, status: 503, blob: undefined } : null) });
    expect(r.body.status).toBe('completed');
    expect(r.manifests.map(m => m.identity)).toEqual([true, false]);
    expect(r.body.sections.find(s => /^A1\./.test(s.heading)).body).toMatch(/University College School could not be matched to a school in the government register/);
    expect(r.logs.some(l => l.event === 'govuk_gias_fail')).toBe(true);              // the cause is in the log
  }, SLOW);

  test('a single unknown school is NOT retried (nothing suggests a hiccup)', async () => {
    const r = await runScenario('b1-unknown-school');
    expect(r.logs.some(l => l.event === 'govuk_gias_second_chance')).toBe(false);
  }, SLOW);
});

describe('Branch 3: the area table degrades honestly', () => {
  const rowsOf = (body) => body.sections.find(x => /^A2\. Nearby/.test(x.heading)).body;
  const down = (re) => (e) => (re.test(e.url) ? { ...e, status: 503, blob: undefined } : null);

  test('walking-route service down → still a full table, with straight-line distances marked as such', async () => {
    const r = await runScenario('b3-se16-area', { override: down(/routing\.openstreetmap\.de/) });
    expect(r.body.status).toBe('completed');
    const a2 = rowsOf(r.body);
    expect(a2).toMatch(/_\*Straight-line distances \(the walking-route service did not answer: HTTP 503\)/);        // the reason is on the page, so a live failure explains itself
    expect(a2).toMatch(/\| \d\.\d+ mi\* \|/);
    expect(a2).not.toContain('⚠ The walk is at least');
    expect(r.logs.find(l => l.event === 'area_schools_walking')).toMatchObject({ available: false });
    expect(r.modelPayloads[0].instructions).not.toContain('(LONG DETOUR vs straight line)');   // not told about detours we could not measure
  }, SLOW);

  test('Ofsted down → results bands remain, the Inspection column is a dash, and every school is still listed', async () => {
    const r = await runScenario('b3-se16-area', { override: down(/reports\.ofsted\.gov\.uk/) });
    const a2 = rowsOf(r.body);
    expect(a2).toMatch(/\| Strong \(reading, writing & maths \d+%\)/);
    const redriff = a2.split('\n').find(l => /^\| \*\*Redriff Primary/.test(l));
    expect(redriff.split('|')[4].trim()).toBe('—');
    expect(a2.split('\n').filter(l => l.startsWith('| **')).length).toBeGreaterThanOrEqual(25);
  }, SLOW);

  test('the EES results API down → inspection bands remain; results show a dash, not "no results yet"', async () => {
    const r = await runScenario('b3-se16-area', { override: down(/api\.education\.gov\.uk/) });
    const redriff = rowsOf(r.body).split('\n').find(l => /^\| \*\*Redriff Primary/.test(l));
    const cells = redriff.split('|').map(c => c.trim());
    expect(cells[4]).toMatch(/^Outstanding/);
    expect(cells[5]).toBe('—');
    expect(cells[6]).toBe('Strong (inspection only)');
  }, SLOW);
});

describe('Branch 3: Police UK down', () => {
  test('B2 says the crime data could not be retrieved (never "no crime"), the model is told to claim nothing, and the report completes', async () => {
    const r = await runScenario('b3-se16-area', { override: (e) => (/data\.police\.uk/.test(e.url) ? { ...e, status: 503, blob: undefined } : null) });
    expect(r.body.status).toBe('completed');
    const b2 = r.body.sections.find(x => /^B2\./.test(x.heading)).body;
    expect(b2).toMatch(/could not be retrieved/);
    expect(b2).not.toMatch(/\*\*counts, not rates\*\*/);
    expect(r.modelPayloads[0].instructions).toMatch(/No crime data was retrieved\. Do not make any claim about crime or safety\./);
    expect(r.logs.some(l => l.event === 'crime_fail')).toBe(true);                          // the cause is logged
    expect(r.body.sections.find(x => /^A2\./.test(x.heading))).toBeTruthy();                // the schools table is unaffected
  }, SLOW);
});

describe('the census service (Nomis) is down', () => {
  test('B1 loses the four census tables but keeps deprivation, income and ethnicity-free content; the report completes; nothing says "—"', async () => {
    const r = await runScenario('b3-se16-area', { override: (e) => (/nomisweb\.co\.uk/.test(e.url) ? { ...e, status: 503, blob: undefined } : null) });
    expect(r.body.status).toBe('completed');
    const b1 = r.body.sections.find(x => /^B1\./.test(x.heading)).body;
    expect(b1).toContain('| Deprivation |');
    expect(b1).not.toContain('Age (Census 2021)');
    expect(b1).not.toContain('Highest qualification, adults 16+');
    expect(b1).not.toMatch(/\| — \|/);
    expect(r.body.sections.find(x => /^A2\./.test(x.heading))).toBeTruthy();
  }, SLOW);
});

describe('Branch 3: stations lookup degrades honestly', () => {
  const down = (re) => (e) => (re.test(e.url) ? { ...e, status: 503, blob: undefined } : null);
  test('the walking router down → the station list stays, in straight-line order, with the asterisk note', async () => {
    const r = await runScenario('b3-se16-area', { override: down(/routing\.openstreetmap\.de/) });
    const b4 = r.body.sections.find(x => /^B4\./.test(x.heading)).body;
    expect(b4).toMatch(/\| \*\*[^|]+\*\* \| [^|]+ \| \d\.\d+ mi\* \|/);
    expect(b4).toMatch(/_\*Straight-line distances \(the walking-route service did not answer: HTTP 503\)/);
    expect(r.logs.find(l => l.event === 'stations_walking')).toMatchObject({ available: false });
    expect(r.body.status).toBe('completed');
  }, SLOW);
});

describe('Branch 3: the walking router failing takes BOTH tables to straight lines together, for the same reason, from one request', () => {
  test('router down (HTTP 503): A2 and B4 both say so with the same reason, and only one distinct router URL was asked for (plus its retry)', async () => {
    const r = await runScenario('b3-se16-area', { override: (e) => (/routing\.openstreetmap\.de/.test(e.url) ? { ...e, status: 503, blob: undefined } : null) });
    expect(r.body.status).toBe('completed');
    for (const h of [/^A2\./, /^B4\./]) {
      expect(r.body.sections.find(x => h.test(x.heading)).body).toMatch(/_\*Straight-line distances \(the walking-route service did not answer: HTTP 503\)/);
    }
    const router = r.requested.filter(u => /routing\.openstreetmap\.de/.test(u));
    expect(new Set(router).size).toBe(1);                      // never a separate stations request
    expect(router.length).toBeLessThanOrEqual(2);              // the request and at most one retry of it
  }, SLOW);
});

describe('Branch 3: the nearby-areas crime lookup is only an extra', () => {
  test('postcodes.io reverse lookups down → B2 keeps its category table and trend, just without the comparison', async () => {
    const r = await runScenario('b3-se16-area', { override: (e) => (/api\.postcodes\.io\/postcodes\?lon=[^&]+&lat=[^&]+&limit=1&radius=1000/.test(e.url) ? { ...e, status: 503, blob: undefined } : null) });
    expect(r.body.status).toBe('completed');
    const b2 = r.body.sections.find(x => /^B2\./.test(x.heading)).body;
    expect(b2).toContain('| **All recorded crime** | **3,643** | 100% |');
    expect(b2).toMatch(/month by month/);
    expect(b2).not.toContain('Compared with nearby areas');
    expect(r.modelPayloads[0].instructions).not.toMatch(/Nearby areas, measured the same way/);
  }, SLOW);
});


describe('the research call comes back WITHOUT its Part B and Part C sections (seen live: they arrived as repeated "A2. Observations")', () => {
  const mislabelled = { sections: [{ heading: 'A2. Observations', body: '- Entry points: ...' }, { heading: 'A2. Observations', body: '- Reasons to choose: ...' }, { heading: 'A4. Observations', body: '- Sources: ...' }] };
  // a complete reply: every research section the branches require (B1-B4, C1-C3)
  const good = { sections: ['B1. What It\'s Like to Be a Pupil', 'B2. Admissions', 'B3. Extracurricular', 'B4. Community Sentiment', 'C1. School Character', 'C2. Pros and Cons', 'C3. Best Next Moves'].map(heading => ({ heading, body: '- Scripted text for this section.', flag: 'none' })) };
  const without = (...ids) => ({ sections: good.sections.filter(s => !ids.some(id => s.heading.startsWith(`${id}.`))) });

  test('Branch 1: the first reply is mislabelled, the retry is good → completed, with Parts B and C, and the retry is logged', async () => {
    const r = await runScenario('b1-redriff-primary', { model: { analysis: [mislabelled, good] } });
    expect(r.body.status).toBe('completed');
    expect(r.body.sections.some(s => /^B1\./.test(s.heading))).toBe(true);
    expect(r.body.sections.some(s => /^C1\./.test(s.heading))).toBe(true);
    expect(r.modelCalls.filter(c => c === 'call2')).toHaveLength(2);
    expect(r.logs.filter(l => l.event === 'call2_missing_parts')).toEqual([expect.objectContaining({ attempt: 1, headings: ['A2. Observations', 'A2. Observations', 'A4. Observations'] })]);
    // the retry is not the same request again: only the second attempt carries the reminder, the instructions always carry the rule
    const withNote = r.modelPayloads.filter(x => /previous reply left out the Part B and Part C sections/.test(String(x.input)));
    expect(withNote).toHaveLength(1);
    expect(r.modelPayloads.indexOf(withNote[0])).toBe(r.modelPayloads.length - 1);
    expect(r.modelPayloads.some(x => /Always write every section listed below, whatever the question asks for/.test(String(x.instructions)))).toBe(true);
  }, SLOW);

  test('Branch 1: ONE section missing (B1 was skipped in one of four live Eton runs) → asked again, naming it; the retry is complete → completed, no warning', async () => {
    const r = await runScenario('b1-redriff-primary', { model: { analysis: [without('B1'), good] } });
    expect(r.body.status).toBe('completed');
    expect(r.body._warning).toBeUndefined();
    expect(r.body.sections.some(s => /^B1\./.test(s.heading))).toBe(true);
    expect(r.modelCalls.filter(c => c === 'call2')).toHaveLength(2);
    expect(r.logs.filter(l => l.event === 'call2_missing_parts')).toEqual([expect.objectContaining({ attempt: 1, missing: ['B1'] })]);
    const note = r.modelPayloads.filter(x => /left out these sections: B1\./.test(String(x.input)));
    expect(note).toHaveLength(1);                                                            // only the retry, and it names the section
  }, SLOW);

  test('Branch 1: still missing after the retry → the answer is kept (completed) with a warning naming the section', async () => {
    const r = await runScenario('b1-redriff-primary', { model: { analysis: [without('B1'), without('B1')] } });
    expect(r.body.status).toBe('completed');
    expect(r.body._warning).toMatch(/Some sections are missing from this answer: B1\./);
    expect(r.body.sections.some(s => /^C1\./.test(s.heading))).toBe(true);                    // everything else is there
    expect(r.modelCalls.filter(c => c === 'call2')).toHaveLength(2);
    expect(r.logs.filter(l => l.event === 'call2_missing_parts').map(l => [l.attempt, l.missing])).toEqual([[1, ['B1']], [2, ['B1']]]);
  }, SLOW);

  test('Branch 1: a retry that is WORSE is not used; one that fails (HTTP 500) does not lose the first reply', async () => {
    const worse = await runScenario('b1-redriff-primary', { model: { analysis: [without('B1'), without('B1', 'B2', 'C2')] } });
    expect(worse.body.sections.some(s => /^B2\./.test(s.heading))).toBe(true);               // the first reply (missing only B1) was kept
    expect(worse.body._warning).toMatch(/: B1\./);
    const failed = await runScenario('b1-redriff-primary', { model: { analysis: [without('B1'), 500] } });
    expect(failed.body.status).toBe('completed');
    expect(failed.body._warning).toMatch(/: B1\./);
    expect(failed.body.sections.some(s => /^C1\./.test(s.heading))).toBe(true);
  }, SLOW * 2);

  test('Branch 2: one section missing → asked again; still missing → the comparison is kept with a warning', async () => {
    const fixed = await runScenario('b2-caterham-vs-ucs', { model: { analysis: [without('C2'), good] } });
    expect(fixed.body.status).toBe('completed'); expect(fixed.body._warning).toBeUndefined();
    expect(fixed.modelCalls.filter(c => c === 'call2')).toHaveLength(2);
    const kept = await runScenario('b2-caterham-vs-ucs', { model: { analysis: [without('C2'), without('C2')] } });
    expect(kept.body.status).toBe('completed');
    expect(kept.body._warning).toMatch(/Some sections are missing from this comparison: C2\./);
  }, SLOW * 2);

  test('Branch 1: a good first reply is NOT asked twice (the guard costs nothing when nothing is wrong)', async () => {
    const r = await runScenario('b1-redriff-primary', { model: { analysis: good } });
    expect(r.modelCalls.filter(c => c === 'call2')).toHaveLength(1);
    expect(r.logs.some(l => l.event === 'call2_missing_parts')).toBe(false);
  }, SLOW);

  test('Branch 1: bad twice → partial with a plain warning (Part A and the quick take are kept)', async () => {
    const r = await runScenario('b1-redriff-primary', { model: { analysis: [mislabelled, mislabelled] } });
    expect(r.body.status).toBe('partial');
    expect(r.body._warning).toMatch(/Part B and Part C came back incomplete/);
    expect(r.body.title).toBeTruthy();
  }, SLOW);

  test('Branch 2: the first reply is mislabelled, the retry is good → a normal comparison', async () => {
    const r = await runScenario('b2-caterham-vs-ucs', { model: { analysis: [mislabelled, good] } });
    expect(r.body.status).toBe('completed');
    expect(r.body.sections.some(s => /^B1\./.test(s.heading))).toBe(true);
    expect(r.modelCalls.filter(c => c === 'call2')).toHaveLength(2);
    const withNote = r.modelPayloads.filter(x => /previous reply left out the Part B and Part C sections/.test(String(x.input)));
    expect(withNote).toHaveLength(1);                                                         // only the retry carries the reminder
    expect(r.modelPayloads.some(x => /Always write every section listed below, whatever the question asks for/.test(String(x.instructions)))).toBe(true);
  }, SLOW);

  test('Branch 2: bad twice → degraded, with the reason in plain words (never "completed")', async () => {
    const r = await runScenario('b2-caterham-vs-ucs', { model: { analysis: [mislabelled, mislabelled] } });
    expect(r.body.status).toBe('degraded');
    expect(r.body.summary).toMatch(/came back incomplete/);
  }, SLOW);

  test('no retry when there is not enough of the Lambda\'s time left (it must never run past its own timeout)', async () => {
    const realNow = Date.now; let t = realNow();
    Date.now = () => (t += 40_000);                                           // each look at the clock jumps 40 s ahead
    try {
      const r = await runScenario('b1-redriff-primary', { model: { analysis: [mislabelled, good] } });
      expect(r.modelCalls.filter(c => c === 'call2')).toHaveLength(1);
      expect(r.body.status).toBe('partial');
    } finally { Date.now = realNow; }
  }, SLOW);
});

describe('the page sends the school names as typed (`schools`): they are used as given', () => {
  test('Branch 2: a sentence the name-finder could not split, with both names given, resolves both schools', async () => {
    const r = await runScenario('b2-caterham-vs-ucs', { bodyExtras: { question: 'compare caterham and ucs please', schools: ['Caterham School', 'University College School'] } });
    expect(r.body.status).toBe('completed');
    expect(r.manifests.map(m => m.urn)).toEqual(['125427', '100065']);
    const control = await runScenario('b2-caterham-vs-ucs', { bodyExtras: { question: 'compare caterham and ucs please' } });      // the same sentence WITHOUT the names
    expect(control.manifests.map(m => m.urn)).not.toEqual(['125427', '100065']);                                                  // so the names are what resolved it
  }, SLOW);

  test('without them (any other caller) the names are still found in the sentence', async () => {
    const r = await runScenario('b2-caterham-vs-ucs');
    expect(r.manifests.map(m => m.urn)).toEqual(['125427', '100065']);
  }, SLOW);

  test('unusable `schools` (wrong type) are ignored, never an error', async () => {
    const r = await runScenario('b2-caterham-vs-ucs', { bodyExtras: { schools: 'Caterham School' } });
    expect(r.statusCode).toBe(200);
    expect(r.manifests.map(m => m.urn)).toEqual(['125427', '100065']);
  }, SLOW);
});
