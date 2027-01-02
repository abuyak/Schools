/**
 * ACCEPTANCE — feature flags through the real handler (features.js).
 *
 * Test titles carry a tag, [flag <id> on] or [flag <id> off]. __tests__/unit/feature-coverage.test.js scans for them and
 * FAILS if any feature in the registry has no "on" test or no "off" test, so a flag cannot be added without proving both:
 *   on  = the feature works and is there;   off = it is gone, AND the work behind it was not done (no lookups, no model call).
 */
import { runScenario } from '../support/run-scenario.js';
import { flagTest } from '../support/flag-test.js';
import { FEATURES, resolveFeatures } from '../../features.js';
import { setRateLimitStore } from '../../rate-limit.js';
import { DEFAULT_STUBS } from '../support/http-replay.js';

const SLOW = 120_000;
const ADMIN = { ADMIN_KEY: 'test-admin-key' };
const SCENARIO_FOR = { 'branch.1': 'b1-redriff-primary', 'branch.2': 'b2-caterham-vs-ucs', 'branch.3': 'b3-se16-area', 'branch.4': 'b4-southwark-backup' };
const branches = Object.keys(SCENARIO_FOR);

/** Calls the handler directly (GET /api/features, analytics POSTs) with a temporary environment; returns the response and the log lines. */
async function call(event, env = {}) {
  const saved = {};
  for (const [k, v] of Object.entries({ OPENAI_API_KEY: 'test-key', ...env })) { saved[k] = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  const { handler } = await import('../../index.js');
  const logs = []; const realLog = console.log;
  console.log = (line) => { try { logs.push(JSON.parse(line)); } catch { /* not a log line */ } };
  let res;
  try { res = await handler(event); } finally {
    console.log = realLog;
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  return { res, body: JSON.parse(res.body), logs };
}
const GET_FEATURES = { requestContext: { http: { method: 'GET', path: '/api/features' } } };
const analytics = (payload) => ({ requestContext: { http: { method: 'POST', path: '/api/analytics/click' } }, body: JSON.stringify(payload) });

describe('GET /api/features: what the page is told', () => {
  test('by default: every feature at its default, never cached', async () => {
    const { res, body } = await call(GET_FEATURES, { FEATURES: undefined });
    expect(res.statusCode).toBe(200);
    expect(res.headers['Cache-Control']).toBe('no-store');
    expect(body.features).toEqual(Object.fromEntries(Object.entries(FEATURES).map(([id, f]) => [id, f.default])));
  });
  test('the FEATURES environment variable changes the answer, with no deploy', async () => {
    const { body } = await call(GET_FEATURES, { FEATURES: 'branch.4:off,platform.paywall:on' });
    expect(body.features['branch.4']).toBe(false);
    expect(body.features['platform.paywall']).toBe(true);
    expect(body.features['branch.1']).toBe(true);
  });
  test('a typo in FEATURES is ignored and logged, and does not take the endpoint down', async () => {
    const { res, body, logs } = await call(GET_FEATURES, { FEATURES: 'branch.9:off,branch.2:of' });
    expect(res.statusCode).toBe(200);
    expect(body.features['branch.2']).toBe(true);
    expect(logs.find(l => l.event === 'features_warning').warnings.join('|')).toMatch(/unknown feature "branch\.9".*"branch\.2": "of" is not on or off/);
  });
  test('it does not leak the setting itself or any warning text to the browser', async () => {
    const { res } = await call(GET_FEATURES, { FEATURES: 'branch.9:off' });
    expect(res.body).not.toMatch(/branch\.9|warning/i);
  });
});

/** What "on" and "off" mean for a branch (the same for all four). */
const branchOn = (id) => async () => {
  const r = await runScenario(SCENARIO_FOR[id], { env: { FEATURES: `${id}:on` } });   // explicit: a branch that is off by default must be switched on
  expect(r.statusCode).toBe(200);
  expect(r.body.sections.length).toBeGreaterThan(0);
  expect(r.requested.length).toBeGreaterThan(0);
};
const branchOff = (id) => async () => {
  const others = branches.filter(b => b !== id);
  const r = await runScenario(SCENARIO_FOR[id], { env: { FEATURES: `${id}:off` } });
  expect(r.statusCode).toBe(404);
  expect(r.body.error).toBe('This question path is not available right now.');
  expect(r.body.feature).toBe(id);
  expect(r.requested).toEqual([]);                                       // not one request: no government source, no model
  expect(r.modelCalls).toEqual([]);
  expect(r.logs.find(l => l.event === 'research_request')).toMatchObject({ status: 'feature_off', branch: r.scenario.branch, feature: id });
  const other = await runScenario(SCENARIO_FOR[others[0]], { env: { FEATURES: `${id}:off` } });
  expect(other.statusCode).toBe(200);                                    // switching one branch off leaves the rest alone
};
describe('a branch is a feature: on works, off is refused BEFORE any lookup or model call', () => {
  flagTest('branch.1', 'on', 'the branch runs and returns its report', branchOn('branch.1'), SLOW);
  flagTest('branch.1', 'off', 'refused with a plain message, nothing fetched, the others still work', branchOff('branch.1'), SLOW);
  flagTest('branch.2', 'on', 'the branch runs and returns its report', branchOn('branch.2'), SLOW);
  flagTest('branch.2', 'off', 'refused with a plain message, nothing fetched, the others still work', branchOff('branch.2'), SLOW);
  flagTest('branch.3', 'on', 'the branch runs and returns its report', branchOn('branch.3'), SLOW);
  flagTest('branch.3', 'off', 'refused with a plain message, nothing fetched, the others still work', branchOff('branch.3'), SLOW);
  flagTest('branch.4', 'on', 'the branch runs and returns its report', branchOn('branch.4'), SLOW);
  flagTest('branch.4', 'off', 'refused with a plain message, nothing fetched, the others still work', branchOff('branch.4'), SLOW);
});

describe('Branch 4 is off by default (not enough official data behind it yet)', () => {
  test('[flag branch.4 off] with no FEATURES setting it is refused, the page is told, and nothing is fetched or sent to the model', async () => {
    const r = await runScenario('b3-se16-area', { env: { FEATURES: undefined } });          // sanity: the other branches still run by default
    expect(r.statusCode).toBe(200);
    const b4 = await runScenario('b4-southwark-backup', { env: { FEATURES: undefined } });
    expect(b4.statusCode).toBe(404);
    expect(b4.body.error).toBe('This question path is not available right now.');
    expect(b4.requested).toEqual([]);
    expect(b4.modelPayloads ?? []).toEqual([]);
  }, SLOW);
  test('FEATURES=branch.4:on switches it on without touching anything else', async () => {
    const r = await runScenario('b4-southwark-backup');                                     // the scenario carries branch.4:on
    expect(r.statusCode).toBe(200);
  }, SLOW);
});

describe('the analytics and feedback endpoint: three separate features', () => {
  const E = { branch_selected: 'platform.analytics', question_submitted: 'platform.analytics', result_rendered: 'platform.analytics', feedback_submit: 'platform.feedback_form', section_feedback: 'platform.section_feedback' };
  const logged = (r) => r.logs.some(l => l.event === 'feedback');

  test('[flag platform.analytics on] usage events are logged', async () => {
    const r = await call(analytics({ event: 'branch_selected', branch: 'prompt_branch_3' }), { FEATURES: undefined });
    expect(r.body.status).toBe('logged'); expect(logged(r)).toBe(true);
  });
  test('[flag platform.analytics off] usage events are acknowledged but NOT logged; feedback is unaffected', async () => {
    const env = { FEATURES: 'platform.analytics:off' };
    for (const e of ['branch_selected', 'question_submitted', 'result_rendered']) {
      const r = await call(analytics({ event: e }), env);
      expect(r.res.statusCode).toBe(200); expect(r.body.status).toBe('ignored'); expect(logged(r)).toBe(false);
    }
    expect(logged(await call(analytics({ event: 'feedback_submit', text: 'hello' }), env))).toBe(true);
    expect(logged(await call(analytics({ event: 'section_feedback', rating: 'up' }), env))).toBe(true);
  });

  test('[flag platform.feedback_form on] a submitted form is logged with its text', async () => {
    const r = await call(analytics({ event: 'feedback_submit', branch: 'prompt_branch_3', text: 'B4 was useful' }), { FEATURES: undefined });
    expect(r.logs.find(l => l.event === 'feedback')).toMatchObject({ name: 'feedback_submit', text: 'B4 was useful' });
  });
  test('[flag platform.feedback_form off] a submitted form is dropped (and nothing else stops)', async () => {
    const env = { FEATURES: 'platform.feedback_form:off' };
    const r = await call(analytics({ event: 'feedback_submit', text: 'x' }), env);
    expect(r.body.status).toBe('ignored'); expect(logged(r)).toBe(false);
    expect(logged(await call(analytics({ event: 'branch_selected' }), env))).toBe(true);
    expect(logged(await call(analytics({ event: 'section_feedback' }), env))).toBe(true);
  });

  test('[flag platform.section_feedback on] section thumbs are logged with the section and rating', async () => {
    const r = await call(analytics({ event: 'section_feedback', branch: 'prompt_branch_3', section: 'B4. Connectivity', rating: 'up' }), { FEATURES: undefined });
    expect(r.logs.find(l => l.event === 'feedback')).toMatchObject({ name: 'section_feedback', section: 'B4. Connectivity', rating: 'up' });
  });
  test('[flag platform.section_feedback off] section thumbs are dropped (and nothing else stops)', async () => {
    const env = { FEATURES: 'platform.section_feedback:off' };
    const r = await call(analytics({ event: 'section_feedback', rating: 'up' }), env);
    expect(r.body.status).toBe('ignored'); expect(logged(r)).toBe(false);
    expect(logged(await call(analytics({ event: 'feedback_submit', text: 'x' }), env))).toBe(true);
  });

  test('every event the page can send belongs to exactly one feature', () => {
    for (const [e, id] of Object.entries(E)) expect(FEATURES[id]).toBeDefined();
  });
});

describe('the paywall flag, server side', () => {
  test('[flag platform.paywall on] the server reports it on when asked to (the page shows the panel: see the browser tests)', async () => {
    expect((await call(GET_FEATURES, { FEATURES: 'platform.paywall:on' })).body.features['platform.paywall']).toBe(true);
  });
  test('[flag platform.paywall off] it is off by default, and the server says so', async () => {
    expect((await call(GET_FEATURES, { FEATURES: undefined })).body.features['platform.paywall']).toBe(false);
    expect(resolveFeatures({ setting: '' }).flags['platform.paywall']).toBe(false);
  });
});

describe('a per-request override (_features) is for the admin only', () => {
  test('with the right _adminKey it switches a branch off for that request alone', async () => {
    const r = await runScenario('b3-se16-area', { env: { ...ADMIN, FEATURES: undefined }, bodyExtras: { _adminKey: 'test-admin-key', _features: 'branch.3:off' } });
    expect(r.statusCode).toBe(404);
    expect(r.requested).toEqual([]);
    const normal = await runScenario('b3-se16-area', { env: { ...ADMIN, FEATURES: undefined } });
    expect(normal.statusCode).toBe(200);                                   // the next ordinary request is untouched
  }, SLOW);
  test('with a wrong or missing key it is ignored', async () => {
    for (const extras of [{ _features: 'branch.3:off' }, { _adminKey: 'wrong', _features: 'branch.3:off' }]) {
      const r = await runScenario('b3-se16-area', { env: { ...ADMIN, FEATURES: undefined }, bodyExtras: extras });
      expect(r.statusCode).toBe(200);
    }
  }, SLOW);
  test('with the key it can also switch a branch ON that the environment turned off (to try it before releasing it)', async () => {
    const r = await runScenario('b3-se16-area', { env: { ...ADMIN, FEATURES: 'branch.3:off' }, bodyExtras: { _adminKey: 'test-admin-key', _features: 'branch.3:on' } });
    expect(r.statusCode).toBe(200);
  }, SLOW);
});


describe('branch.3.web_admissions: web research into each shortlisted school\'s admissions (off by default)', () => {
  const OFF = { FEATURES: undefined };
  const ON = { FEATURES: 'branch.3.web_admissions:on' };
  const searchTool = (p) => (p.tools ?? []).some(t => t.type === 'web_search');

  flagTest('branch.3.web_admissions', 'on', 'the web-search tool is in the request, the model is REQUIRED to use it, and the prompt tells it to research admissions', async () => {
    const r = await runScenario('b3-se16-area', { env: ON });
    const p = r.modelPayloads[0];
    expect(searchTool(p)).toBe(true);
    expect(p.tool_choice).toBe('required');
    expect(p.include).toEqual(['web_search_call.action.sources']);
    expect(p.instructions).toMatch(/You MUST run web searches before writing A3/);
    expect(p.instructions).not.toMatch(/Do NOT search the web/);
    expect(p.instructions).not.toMatch(/<!--/);                                      // the block markers never reach the model
  }, SLOW);

  flagTest('branch.3.web_admissions', 'off', 'NO web-search tool, no forced tool choice, no search instruction: nothing for the model to spend search tokens on', async () => {
    const r = await runScenario('b3-se16-area', { env: OFF });
    const p = r.modelPayloads[0];
    expect(searchTool(p)).toBe(false);
    expect(p).not.toHaveProperty('tools');
    expect(p).not.toHaveProperty('tool_choice');
    expect(p).not.toHaveProperty('include');
    expect(p.instructions).not.toMatch(/You MUST run web searches/);
    expect(p.instructions).not.toMatch(/search for its admissions rules/);
    expect(p.instructions).toMatch(/\*\*Do NOT search the web\.\*\* This report does not check admissions/);
    expect(p.instructions).not.toMatch(/<!--/);
    expect(r.statusCode).toBe(200);
    expect(r.body.sections.some(s => /^A2\./.test(s.heading))).toBe(true);           // the report itself is complete
  }, SLOW);

  test('off sends a SMALLER request than on (the tool definition and the search paragraph are gone)', async () => {
    const on = await runScenario('b3-se16-area', { env: ON });
    const off = await runScenario('b3-se16-area', { env: OFF });
    expect(JSON.stringify(off.modelPayloads[0]).length).toBeLessThan(JSON.stringify(on.modelPayloads[0]).length);
  }, SLOW);

  test('the flag belongs to branch 3: switching branch.3 off takes it with it, and other branches keep their own search either way', async () => {
    const b1 = await runScenario('b1-redriff-primary', { env: OFF });
    expect(b1.modelPayloads.some(searchTool)).toBe(true);                                // Branch 1 call 2 still searches
    const b3off = await runScenario('b3-se16-area', { env: { FEATURES: 'branch.3:off,branch.3.web_admissions:on' } });
    expect(b3off.statusCode).toBe(404);
  }, SLOW);

  test('the A3 prompt text for the off state does not invite the model to invent admissions claims', async () => {
    const p = (await runScenario('b3-se16-area', { env: OFF })).modelPayloads[0];
    expect(p.instructions).toMatch(/Never write "Competitive", "Tight catchment" or "Open"/);
    expect(p.instructions).toMatch(/do NOT name a school that is not in the table/);
  }, SLOW);
});

describe('platform.verdict_block: the verdict at the top of an answer', () => {
  const asked = (r) => r.modelPayloads.filter(x => /produce exactly (three|four) things/.test(String(x.instructions)));    // the quick-take calls
  flagTest('platform.verdict_block', 'on', 'Branch 1 and 2: the model is asked for a verdict (schema and prompt) and it reaches the answer; Branch 3 builds one from the assessment', async () => {
    const b1 = await runScenario('b1-redriff-primary', { env: { FEATURES: undefined } });
    expect(b1.body.verdict).toMatchObject({ headline: expect.stringMatching(/^Scripted verdict/), reason: expect.any(String), tone: expect.stringMatching(/^(good|mixed|caution|neutral)$/) });
    const q1 = asked(b1);
    expect(q1).toHaveLength(1);
    expect(q1[0].text.format.schema.properties.verdict).toBeTruthy();
    expect(q1[0].text.format.schema.required).toContain('verdict');
    expect(q1[0].text.format.schema.properties.verdict.properties.outlook.enum).toEqual(['positive', 'mixed', 'negative']);
    expect(String(q1[0].instructions)).toMatch(/exactly four things/);
    expect(String(q1[0].instructions)).toMatch(/\*\*verdict\*\*/);
    expect(String(q1[0].instructions)).not.toMatch(/<!--/);                      // the markers never reach the model

    const b2 = await runScenario('b2-caterham-vs-ucs', { env: { FEATURES: undefined } });
    expect(b2.body.verdict).toMatchObject({ tone: 'neutral' });                 // which school is better is not a good or bad result
    expect(String(asked(b2)[0].instructions)).toMatch(/better choice for THIS parent/);

    const b3 = await runScenario('b3-se16-area', { env: { FEATURES: undefined } });
    expect(b3.body.verdict.headline).toMatch(/well-rated state primar(y|ies) within a mile|No well-rated state primary/);
    expect(b3.body.verdict.reason).toMatch(/^Of \d+ state primaries and \d+ state secondaries within a mile, \d+ and \d+ are Strong or Good/);
  }, SLOW * 3);

  flagTest('platform.verdict_block', 'off', 'no verdict is asked for (schema and prompt carry nothing of it) and none is sent, on all three branches', async () => {
    for (const name of ['b1-redriff-primary', 'b2-caterham-vs-ucs', 'b3-se16-area']) {
      const r = await runScenario(name, { env: { FEATURES: 'platform.verdict_block:off' } });
      expect(r.statusCode).toBe(200);
      expect('verdict' in r.body).toBe(false);
      for (const p of r.modelPayloads) {
        expect(p.text?.format?.schema?.properties?.verdict).toBeUndefined();
        expect(String(p.instructions)).not.toMatch(/\*\*verdict\*\*|exactly four things|<!--/);
      }
      if (name !== 'b3-se16-area') expect(String(asked(r)[0].instructions)).toMatch(/exactly three things/);
    }
  }, SLOW * 3);
});

describe('branch.3.area_assessment: B5, the model\'s critical reading of B1 to B4', () => {
  const headings = (r) => r.body.sections.map(s => s.heading);
  flagTest('branch.3.area_assessment', 'on', 'the model is handed the Part B figures and asked for B5; B5 lands after B4, before C1, under the fixed AI-reading line', async () => {
    const r = await runScenario('b3-se16-area', { env: { FEATURES: undefined } });
    const instr = String(r.modelPayloads[0].instructions);
    expect(instr).toMatch(/## B5\. Area Assessment/);
    expect(instr).toMatch(/## Area facts shown in Part B \(B1-B4\)/);
    expect(instr).toMatch(/### B3\. Housing/);                                   // the text the parent sees
    expect(instr).not.toMatch(/<!--/);
    const h = headings(r);
    expect(h.indexOf('B5. Area Assessment')).toBe(h.indexOf('B4. Connectivity') + 1);
    expect(h.indexOf('B5. Area Assessment')).toBeLessThan(h.indexOf('C1. Area Scorecard'));
    const b5 = r.body.sections.find(s => s.heading === 'B5. Area Assessment');
    expect(b5.body).toMatch(/^_A critical reading of B1 to B4 above, written by AI/);
    expect(b5._partLabel).toBeUndefined();                                         // Part B's label stays on B1
  }, SLOW);

  flagTest('branch.3.area_assessment', 'off', 'nothing about B5 is sent to the model and a B5 it returns anyway is dropped', async () => {
    const off = await runScenario('b3-se16-area', { env: { FEATURES: 'branch.3.area_assessment:off' } });
    const instr = String(off.modelPayloads[0].instructions);
    expect(instr).not.toMatch(/B5\. Area Assessment|Area facts shown in Part B|<!--/);
    expect(headings(off)).not.toContain('B5. Area Assessment');
    // a model that writes B5 regardless: it is dropped, and logged
    const rogue = await runScenario('b3-se16-area', { env: { FEATURES: 'branch.3.area_assessment:off' }, model: { analysis: { title: 'T', summary: 'S', scorecard: [], sections: [
      { heading: 'A1. Direct Answer', body: 'a1', flag: 'none' }, { heading: 'B5. Area Assessment', body: '- **Safety and crime:** invented text that must not appear on the page.', flag: 'none' }, { heading: 'C1. Area Scorecard', body: 'c1', flag: 'none' }] } } });
    expect(headings(rogue)).not.toContain('B5. Area Assessment');
    expect(JSON.stringify(rogue.body)).not.toContain('invented text');
    expect(rogue.logs.some(l => l.event === 'b5_dropped' && l.reason === 'feature_off')).toBe(true);
  }, SLOW * 2);

  test('the check on what the model wrote is logged: an invented number and a market word in the bottom line are named; a clean B5 logs nothing ungrounded', async () => {
    const model = (b5) => ({ analysis: { title: 'T', summary: 'S', scorecard: [], sections: [
      { heading: 'A1. Direct Answer', body: 'a1', flag: 'none' }, { heading: 'B5. Area Assessment', body: b5, flag: 'none' }, { heading: 'C1. Area Scorecard', body: 'c1', flag: 'none' }] } });
    const rogue = await runScenario('b3-se16-area', { env: { FEATURES: undefined }, model: model('- **Housing and prices:** The median is up 987654 on last year.\n- **Bottom line:** Strong local housing demand makes this a popular area.') });
    const bad = rogue.logs.find(l => l.event === 'b5_check');
    expect(bad.ungrounded).toContain('987654');
    expect(bad.ungroundedCount).toBeGreaterThanOrEqual(1);
    expect(bad.bannedInBottomLine.sort()).toEqual(['demand', 'popular']);
    expect(rogue.body.sections.some(s => s.heading === 'B5. Area Assessment')).toBe(true);       // logged, not removed: the page is unchanged
    const clean = await runScenario('b3-se16-area', { env: { FEATURES: undefined } });
    const ok = clean.logs.find(l => l.event === 'b5_check');
    expect(ok).toBeTruthy();
    expect(ok.bannedInBottomLine).toEqual([]);
    const off = await runScenario('b3-se16-area', { env: { FEATURES: 'branch.3.area_assessment:off' }, model: model('- **Bottom line:** popular demand 987654 text text text text text text.') });
    expect(off.logs.some(l => l.event === 'b5_check')).toBe(false);                               // off: not even looked at
    const instr = String((await runScenario('b3-se16-area', { env: { FEATURES: undefined } })).modelPayloads[0].instructions);
    expect(instr).toMatch(/built ONLY from figures in the block/);
    expect(instr).toMatch(/never write "demand"/);
  }, SLOW * 3);

  test('the parent flag turns it off with the branch: branch.3 off means no B5 either', async () => {
    const r = await runScenario('b3-se16-area', { env: { FEATURES: 'branch.3:off' } });
    expect(r.statusCode).toBe(404);
  }, SLOW);
});

describe('platform.feedback_tickets: a Trello card for written feedback', () => {
  const SET = { TRELLO_KEY: 'KEYVALUE', TRELLO_TOKEN: 'TOKENVALUE', TRELLO_LIST_ID: 'LISTID' };
  const form = { event: 'feedback_submit', branch: 'prompt_branch_1', section: 'A7. Area Context', rating: 'down', text: 'The deprivation line confused me.', email: 'a@b.co' };
  /** Runs the feedback POST with fetch replaced by a recorder; returns what was sent to Trello and the log lines. */
  async function post(payload, env) {
    const calls = []; const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return { ok: true, status: 200, json: async () => ({}), text: async () => '' }; };
    try { const r = await call(analytics(payload), env); return { ...r, calls: calls.filter(c => c.init?.method === 'POST' || /\/cards$/.test(c.url)).filter(c => /\/cards$/.test(c.url)), all: calls }; } finally { globalThis.fetch = realFetch; }
  }

  flagTest('platform.feedback_tickets', 'on', 'written feedback makes one card on the configured list; thumbs and short text make none; the log line is still written', async () => {
    const on = await post(form, { ...SET, FEATURES: 'platform.feedback_tickets:on' });
    expect(on.body.status).toBe('logged');
    expect(on.logs.some(l => l.event === 'feedback')).toBe(true);
    expect(on.calls).toHaveLength(1);
    expect(on.calls[0].url).toBe('https://api.trello.com/1/cards');
    expect(JSON.parse(on.calls[0].init.body)).toMatchObject({ idList: 'LISTID', name: '[Branch 1] The deprivation line confused me.' });
    expect(on.logs.find(l => l.event === 'feedback_ticket')).toMatchObject({ ok: true, status: 200 });
    expect(JSON.stringify(on.logs)).not.toMatch(/KEYVALUE|TOKENVALUE/);                           // credentials never reach a log line
    // the build that took the feedback (APP_VERSION, set by the deploy) is on the card and in the log line; unset or odd text says "not recorded"
    const versioned = await post(form, { ...SET, FEATURES: 'platform.feedback_tickets:on', APP_VERSION: '4aa9e82' });
    expect(JSON.parse(versioned.calls[0].init.body).desc).toContain('- App version: 4aa9e82 (https://github.com/abuyak/Schools/commit/4aa9e82)');
    expect(versioned.logs.find(l => l.event === 'feedback')).toMatchObject({ version: '4aa9e82' });
    expect(JSON.parse(on.calls[0].init.body).desc).toContain('- App version: not recorded');
    const odd = await post(form, { ...SET, FEATURES: 'platform.feedback_tickets:on', APP_VERSION: 'x; rm -rf' });
    expect(JSON.parse(odd.calls[0].init.body).desc).toContain('- App version: not recorded');
    const thumbs = await post({ event: 'section_feedback', branch: 'prompt_branch_1', section: 'A7', rating: 'up' }, { ...SET, FEATURES: 'platform.feedback_tickets:on' });
    expect(thumbs.calls).toHaveLength(0);
    const short = await post({ ...form, text: 'ok' }, { ...SET, FEATURES: 'platform.feedback_tickets:on' });
    expect(short.calls).toHaveLength(0);
  }, SLOW);

  flagTest('platform.feedback_tickets', 'off', 'no call to Trello, with the credentials set and the form on: the feedback is only logged (this is also the default)', async () => {
    for (const features of ['platform.feedback_tickets:off', undefined]) {
      const r = await post(form, { ...SET, FEATURES: features });
      expect(r.body.status).toBe('logged');
      expect(r.logs.some(l => l.event === 'feedback')).toBe(true);
      expect(r.calls).toHaveLength(0);
      expect(r.logs.some(l => l.event === 'feedback_ticket')).toBe(false);
    }
  }, SLOW);

  test('on but not configured, or the form switched off, or Trello failing: no card, a clear log line, the visitor still gets "logged"', async () => {
    const notConfigured = await post(form, { FEATURES: 'platform.feedback_tickets:on', TRELLO_KEY: undefined, TRELLO_TOKEN: undefined, TRELLO_LIST_ID: undefined });
    expect(notConfigured.calls).toHaveLength(0);
    expect(notConfigured.logs.find(l => l.event === 'feedback_ticket')).toMatchObject({ ok: false, reason: 'not_configured' });
    expect(notConfigured.body.status).toBe('logged');
    const formOff = await post(form, { ...SET, FEATURES: 'platform.feedback_tickets:on,platform.feedback_form:off' });   // a feature is on only if its parent is
    expect(formOff.body.status).toBe('ignored');
    expect(formOff.calls).toHaveLength(0);
    const calls = []; const realFetch = globalThis.fetch;
    globalThis.fetch = async (url) => { calls.push(String(url)); return { ok: false, status: 401 }; };
    try {
      const failing = await call(analytics(form), { ...SET, FEATURES: 'platform.feedback_tickets:on' });
      expect(failing.body.status).toBe('logged');
      expect(failing.logs.find(l => l.event === 'feedback_ticket')).toMatchObject({ ok: false, status: 401, reason: 'trello_refused' });
      expect(JSON.stringify(failing.logs)).not.toMatch(/KEYVALUE|TOKENVALUE/);
    } finally { globalThis.fetch = realFetch; }
  }, SLOW);
});

describe('platform.rate_limit: a daily limit on answers', () => {
  const store = () => { const n = new Map(); return { calls: 0, n, async increment(k) { this.calls++; n.set(k, (n.get(k) ?? 0) + 1); return n.get(k); } }; };
  const ENVV = { RATE_LIMIT_TABLE: 'T', RATE_LIMIT_PER_VISITOR: '2', RATE_LIMIT_PER_DAY: '1000' };
  const IP = '203.0.113.7';
  afterEach(() => setRateLimitStore(null));

  flagTest('platform.rate_limit', 'on', 'a visitor over the limit gets a plain 429 BEFORE any lookup or model call; the address is never stored; others and the admin key are not affected', async () => {
    const st = store(); setRateLimitStore(st);
    const a = await runScenario('b3-se16-area', { env: ENVV, sourceIp: IP });
    const b = await runScenario('b3-se16-area', { env: ENVV, sourceIp: IP });
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    expect([a.headers['X-Answers-Used'], b.headers['X-Answers-Used']]).toEqual(['1/2', '2/2']);     // the count is visible from outside, so a counter that silently fails open can be told from one that works
    const c = await runScenario('b3-se16-area', { env: ENVV, sourceIp: IP });
    expect(c.statusCode).toBe(429);
    expect(c.headers['X-Answers-Used']).toBe('3/2');
    expect(c.body).toMatchObject({ status: 'rate_limited', httpStatus: 429, scope: 'visitor', limit: 2, message: "You have used today's 2 answers. Please come back tomorrow." });
    expect(c.logs.find(l => l.event === 'research_request')).toMatchObject({ status: 'rate_limited', httpStatus: 429 });
    expect(c.modelCalls).toHaveLength(0);                                                       // no model call
    expect(c.requested).toHaveLength(0);                                                        // no government lookup either
    expect(JSON.stringify([...st.n.keys()])).not.toContain(IP);                                 // the address is never stored
    expect((await runScenario('b3-se16-area', { env: ENVV, sourceIp: '198.51.100.9' })).statusCode).toBe(200);          // another visitor
    expect((await runScenario('b3-se16-area', { env: { ...ENVV, ...ADMIN }, sourceIp: IP, bodyExtras: { _adminKey: 'test-admin-key' } })).statusCode).toBe(200);   // the admin key is not limited
  }, SLOW);

  flagTest('platform.rate_limit', 'on', 'a failing counter lets the request through and the header says "unavailable" (so it is visible, not silent)', async () => {
    setRateLimitStore({ increment: async () => { throw new Error('AccessDenied'); } });
    const r = await runScenario('b3-se16-area', { env: ENVV, sourceIp: IP });
    expect(r.statusCode).toBe(200);
    expect(r.headers['X-Answers-Used']).toBe('unavailable');
    expect(r.logs.find(l => l.event === 'rate_limit_error')).toMatchObject({ error: 'AccessDenied' });
  }, SLOW);

  flagTest('platform.rate_limit', 'off', 'switched off, nothing is counted and nothing is refused even with a table configured; with no table it does nothing either way', async () => {
    const st = store(); setRateLimitStore(st);
    for (let i = 0; i < 3; i++) expect((await runScenario('b3-se16-area', { env: { ...ENVV, FEATURES: 'platform.rate_limit:off' }, sourceIp: IP })).statusCode).toBe(200);
    expect(st.calls).toBe(0);
    expect((await runScenario('b3-se16-area', { env: { ...ENVV, FEATURES: 'platform.rate_limit:off' }, sourceIp: IP })).headers['X-Answers-Used']).toBeUndefined();   // off: no header either
    for (let i = 0; i < 3; i++) expect((await runScenario('b3-se16-area', { env: { RATE_LIMIT_TABLE: undefined }, sourceIp: IP })).statusCode).toBe(200);
    expect(st.calls).toBe(0);
  }, SLOW);
});

describe('branch.3.place_lookup: an area NAME instead of a postcode', () => {
  // The recorded scenario is SE16 5LQ. Only the place lookup is stubbed: the name is "found" at a point, the nearest postcode there is SE16 5LQ,
  // and everything after that replays the recorded government data, exactly as if the postcode had been typed.
  const json = (body) => JSON.stringify(body);
  const FOUND = [...DEFAULT_STUBS,
    { host: 'api.postcodes.io', match: '/places?q=', status: 200, type: 'application/json', body: json({ result: [] }) },
    { host: 'nominatim.openstreetmap.org', status: 200, type: 'application/json', body: json([{ lat: '51.4975', lon: '-0.0536' }]) },
    { host: 'api.postcodes.io', match: '/postcodes?lon=', status: 200, type: 'application/json', body: json({ result: [{ postcode: 'SE16 5LQ' }] }) }];
  const LOST = [...DEFAULT_STUBS,
    { host: 'api.postcodes.io', match: '/places?q=', status: 200, type: 'application/json', body: json({ result: [] }) },
    { host: 'nominatim.openstreetmap.org', status: 200, type: 'application/json', body: json([]) }];
  const ASK = { question: 'What are the schools like near Surrey Quays?' };

  flagTest('branch.3.place_lookup', 'on', 'an area name is found, the official data is used (schools table, Part B, computed scorecard), and the page says which postcode it measured from', async () => {
    const r = await runScenario('b3-se16-area', { stubs: FOUND, bodyExtras: ASK });
    expect(r.body.status).toBe('completed');
    const headings = r.body.sections.map(x => x.heading);
    expect(headings.some(h => /^A2\./.test(h))).toBe(true);                                    // the schools table
    for (const b of ['B1.', 'B2.', 'B3.', 'B4.']) expect(headings.some(h => h.startsWith(b))).toBe(true);     // Part B
    expect(r.body.scorecard.map(x => x.dimension)).toContain('State primary depth');            // computed from the table
    expect(JSON.stringify(r.body)).toMatch(/postcode nearest the middle of SURREY QUAYS/i);      // the page says what it did
    expect(r.logs.find(l => l.event === 'place_lookup')).toMatchObject({ found: true, source: 'openstreetmap' });
  }, SLOW);

  flagTest('branch.3.place_lookup', 'on', 'a name nobody can find gets a plain request for a postcode and NO model call', async () => {
    const r = await runScenario('b3-se16-area', { stubs: LOST, bodyExtras: { question: 'What are the schools like near Bellsize Park?' } });
    expect(r.statusCode).toBe(200);
    expect(r.body).toMatchObject({ status: 'needs_postcode', title: 'Place not found', sections: [], scorecard: [] });
    expect(r.body.summary).toMatch(/give a postcode/i);
    expect(r.modelCalls).toHaveLength(0);
    expect(r.logs.find(l => l.event === 'place_lookup')).toMatchObject({ found: false });
  }, SLOW);

  flagTest('branch.3.place_lookup', 'off', 'switched off, no place lookup is made (no call to postcodes.io places or OpenStreetMap); a name with no postcode gets the same plain request, with no model call', async () => {
    const r = await runScenario('b3-se16-area', { stubs: FOUND, bodyExtras: ASK, env: { FEATURES: 'branch.3.place_lookup:off' } });
    expect(r.requested.some(u => /nominatim|\/places\?q=/.test(u))).toBe(false);
    expect(r.body.status).toBe('needs_postcode');
    expect(r.modelCalls).toHaveLength(0);
    // a postcode is unaffected either way
    const pc = await runScenario('b3-se16-area', { env: { FEATURES: 'branch.3.place_lookup:off' } });
    expect(pc.body.status).toBe('completed');
  }, SLOW);
});

describe('branch.3.further_out: a phase with no state school within a mile is looked for further out', () => {
  // KT4 8PG (Cheam): primary schools only inside a mile, many secondaries within three
  flagTest('branch.3.further_out', 'on', 'the nearest secondaries (1 to 3 miles) are listed with bands, the scorecard rates the phase from them (capped at Good), the verdict says so, and the model is told', async () => {
    const r = await runScenario('b3-primary-only');
    expect(r.body.status).toBe('completed');
    const a2 = r.body.sections.find(x => /^A2/.test(x.heading)).body;
    expect(a2).toContain('**Nearest state secondary schools, 1 to 3 miles away**');
    expect(a2).toMatch(/\(straight line\)/);
    const row = r.body.scorecard.find(x => x.dimension === 'State secondary depth');
    expect(row.rating).not.toBe('unknown');
    expect(['weak', 'mixed', 'good']).toContain(row.rating);                                   // never Strong: none is within walking reach
    expect(row.note).toMatch(/Within 3 miles \(straight-line distances/);
    expect(r.body.verdict.headline).toMatch(/no state secondary within a mile \(\d+ of \d+ within 3 miles/);
    expect(r.logs.find(l => l.event === 'area_further_out')).toMatchObject({ missing: ['secondary'] });
    expect(JSON.stringify(r.modelPayloads)).toContain('Nearest state schools of a phase with none within a mile');
    expect(r.unmatched).toEqual([]);
  }, SLOW);

  flagTest('branch.3.further_out', 'off', 'switched off, no wider search is made (fewer requests, no second table, no mention to the model) and the missing phase is simply Not rated', async () => {
    const on = await runScenario('b3-primary-only');
    const off = await runScenario('b3-primary-only', { env: { FEATURES: 'branch.3.further_out:off' } });
    const a2 = off.body.sections.find(x => /^A2/.test(x.heading)).body;
    expect(a2).not.toContain('miles away');
    expect(off.body.scorecard.find(x => x.dimension === 'State secondary depth')).toMatchObject({ rating: 'unknown', note: 'No state secondary school within a mile.' });
    expect(off.body.verdict.headline).toMatch(/and no state secondary within a mile$/);
    expect(off.logs.some(l => l.event === 'area_further_out')).toBe(false);
    expect(off.requested.length).toBeLessThan(on.requested.length);                               // the further-out schools' lookups were not made
    expect(JSON.stringify(off.modelPayloads)).not.toContain('Nearest state schools of a phase with none within a mile');
  }, SLOW);

  test('an area that has both phases inside the mile makes no wider search', async () => {
    const r = await runScenario('b3-se16-area');
    expect(r.logs.some(l => l.event === 'area_further_out')).toBe(false);
  }, SLOW);
});

describe('branch.3.shortlist: A3 "Where to look first" is chosen by rule, not written by the model', () => {
  flagTest('branch.3.shortlist', 'on', 'A3 is built from the A2 rows (open to any child, entry criteria, independent), a grid the model writes anyway is dropped, and the model is told not to write one', async () => {
    const r = await runScenario('b3-se16-area');
    expect(r.body.status).toBe('completed');
    const headings = r.body.sections.map(s => s.heading);
    expect(headings).toContain('A3. Where to look first');
    expect(headings).not.toContain('A3. Quick Comparison Grid');                                // the scripted model still writes one: it is dropped
    expect(headings.indexOf('A3. Where to look first')).toBe(headings.indexOf('A2. Nearby Schools') + 1);
    const a3 = r.body.sections.find(s => s.heading === 'A3. Where to look first');
    expect(a3.body).toContain('**State schools open to any child**');
    expect(a3.body).toMatch(/chosen by rule, not by AI/);
    expect(a3.body).toMatch(/admissions, catchment areas and oversubscription are not checked/);
    expect(Object.keys(a3)).not.toContain('_shortlist');
    const payload = JSON.stringify(r.modelPayloads);
    expect(payload).toContain('The shortlist (already shown to the reader as section A3');   // the model is told which schools, and not to re-rank
    expect(payload).not.toContain('Output heading:** `## A3. Quick Comparison Grid`');          // and the old grid instruction is not sent
    expect(r.unmatched).toEqual([]);
  }, SLOW);

  flagTest('branch.3.shortlist', 'off', 'switched off, no shortlist is built or shown, the model is asked for the old Quick Comparison Grid again and its grid stays', async () => {
    const r = await runScenario('b3-se16-area', { env: { FEATURES: 'branch.3.shortlist:off' } });
    const headings = r.body.sections.map(s => s.heading);
    expect(headings).not.toContain('A3. Where to look first');
    expect(headings).toContain('A3. Quick Comparison Grid');
    const payload = JSON.stringify(r.modelPayloads);
    expect(payload).not.toContain('The shortlist (already shown to the reader as section A3');
    expect(payload).toContain('Output heading:** `## A3. Quick Comparison Grid`');
  }, SLOW);
});

describe('platform.log_ip: the visitor address in the question log line (on by default since 2026-12-08)', () => {
  const IP = '203.0.113.7';
  flagTest('platform.log_ip', 'on', 'the question\'s log line carries the address; no other line does; the answer is unchanged', async () => {
    const r = await runScenario('b3-se16-area', { env: { FEATURES: 'platform.log_ip:on' }, sourceIp: IP });
    expect(r.statusCode).toBe(200);
    expect(r.logs.find(l => l.event === 'research_request')).toMatchObject({ status: 'completed', ip: IP });
    expect(r.logs.filter(l => l.event !== 'research_request' && l.event !== 'feedback' && 'ip' in l)).toEqual([]);
  }, SLOW);
  flagTest('platform.log_ip', 'off', 'switched off (FEATURES=platform.log_ip:off): the address is in no log line, and not in the answer', async () => {
    const r = await runScenario('b3-se16-area', { env: { FEATURES: 'platform.log_ip:off' }, sourceIp: IP });
    expect(r.statusCode).toBe(200);
    expect(JSON.stringify(r.logs)).not.toContain(IP);
    expect(JSON.stringify(r.body)).not.toContain(IP);
  }, SLOW);
  test('on by default: with no FEATURES setting the question line carries the address, and the answer does not', async () => {
    const r = await runScenario('b3-se16-area', { env: {}, sourceIp: IP });
    expect(r.logs.find(l => l.event === 'research_request')).toMatchObject({ status: 'completed', ip: IP });
    expect(JSON.stringify(r.body)).not.toContain(IP);
  }, SLOW);
});

describe('platform.wales_notice: a question about Wales gets a plain "not covered yet" answer', () => {
  const json = (body) => JSON.stringify(body);
  const WELSH_PC = [...DEFAULT_STUBS, { host: 'api.postcodes.io', match: '/postcodes/CF101AA', status: 200, type: 'application/json', body: json({ result: { postcode: 'CF10 1AA', country: 'Wales' } }) }];
  const ASKS = [
    ['prompt_branch_1', 'b1-redriff-primary', 'Tell me about Ysgol Gyfun Bro Morgannwg'],
    ['prompt_branch_2', 'b2-caterham-vs-ucs', 'Compare Cardiff High School and Whitchurch High School'],
    ['prompt_branch_3', 'b3-se16-area', 'What are the schools like near CF10 1AA?'],
    ['prompt_branch_4', 'b4-southwark-backup', 'We live in Swansea. What are our backup options if we miss our first choice?'],
  ];

  test.each(ASKS)('%s: answered in code, with no model call and no research', async (branch, scenario, question) => {
    const r = await runScenario(scenario, { stubs: WELSH_PC, bodyExtras: { question }, env: { FEATURES: 'branch.4:on' } });
    expect(r.statusCode).toBe(200);
    expect(r.body).toMatchObject({ status: 'not_covered', reason: 'wales', title: "Wales isn't covered yet", scorecard: [] });
    expect(r.body.summary).toMatch(/English government data/);
    expect(r.modelCalls).toHaveLength(0);
    expect(r.logs.find(l => l.event === 'research_request')).toMatchObject({ status: 'not_covered', reason: 'wales' });
  }, SLOW);

  flagTest('platform.wales_notice', 'on', 'a Welsh postcode typed in is recognised by the country postcodes.io gives, and an English one is not turned away', async () => {
    const wales = await runScenario('b3-se16-area', { stubs: WELSH_PC, bodyExtras: { question: 'Schools near CF10 1AA' } });
    expect(wales.body.status).toBe('not_covered');
    expect(wales.requested.some(u => /postcodes\/CF101AA/.test(u))).toBe(true);
    const on = await runScenario('b3-se16-area', { bodyExtras: { question: 'Schools near SE16 5LQ (not Cardiff or anywhere in Wales)' } });
    expect(on.body.status).toBe('not_covered');            // the same words, with the flag on
    const england = await runScenario('b3-se16-area');               // SE16 5LQ: no Welsh words, no Welsh area, no extra lookup
    expect(england.body.status).toBe('completed');
  }, SLOW);

  flagTest('platform.wales_notice', 'off', 'switched off, nothing is checked and the question goes through as before (the model is asked)', async () => {
    const r = await runScenario('b3-se16-area', { stubs: WELSH_PC, bodyExtras: { question: 'Schools near SE16 5LQ (not Cardiff or anywhere in Wales)' }, env: { FEATURES: 'platform.wales_notice:off' } });
    expect(r.body.status).not.toBe('not_covered');
    expect(r.body.status).toBe('completed');
    expect(r.modelCalls.length).toBeGreaterThan(0);
  }, SLOW);
});

describe('branch.1.sentiment_areas: Community Sentiment as labelled areas (feedback ticket 2027-01-02)', () => {
  const research = (r) => r.modelPayloads.find(p => Array.isArray(p.tools) && p.tools.some(t => t.type === 'web_search'))?.instructions ?? '';

  flagTest('branch.1.sentiment_areas', 'on', 'the research call is asked for Parent View, Mumsnet and forums, guides and rating sites, and an overall reading; it searches the guides and rating sites too; nothing of the old wording or the tags is sent', async () => {
    const r = await runScenario('b1-redriff-primary', { env: { FEATURES: 'branch.1.sentiment_areas:on' } });
    const text = research(r);
    expect(text).toContain('**Parent View (official survey)**');
    expect(text).toContain('**Mumsnet and parent forums**');
    expect(text).toContain('**Guides and rating sites**');
    expect(text).toContain('**What it adds up to**');
    expect(text).toMatch(/The Good Schools Guide review is not publicly readable/);
    expect(text).toMatch(/Up to three short quotes/);
    expect(text).toMatch(/a ranking, a page about the site itself or a list of schools is not a parent rating/);
    expect(text).toMatch(/No parent ratings for this school are publicly visible on SNOBE or School Guide/);
    expect(text).toMatch(/5\. `\[school name\] "Good Schools Guide" OR snobe OR schoolguide\.co\.uk parent reviews`/);
    expect(text).toMatch(/6\. `\[school name\] site:reddit\.com`/);
    expect(text).not.toContain('Using results from searches 4 and 5');
    expect(text).not.toMatch(/<!--\s*\/?if:/);
    expect(r.body.status).toBe('completed');
  }, 120_000);

  flagTest('branch.1.sentiment_areas', 'off', 'the research call is asked for the old single section and the two old searches, and none of the new areas; the web-search tool is still sent', async () => {
    const r = await runScenario('b1-redriff-primary', { env: { FEATURES: 'branch.1.sentiment_areas:off' } });
    const text = research(r);
    expect(text).toContain('Using results from searches 4 and 5');
    expect(text).toMatch(/5\. `\[school name\] site:reddit\.com`/);
    for (const gone of ['**Parent View (official survey)**', '**Mumsnet and parent forums**', '**Guides and rating sites**', 'Good Schools Guide', 'snobe']) expect(text).not.toContain(gone);
    expect(text).not.toMatch(/<!--\s*\/?if:/);
    expect(r.modelPayloads.some(p => Array.isArray(p.tools) && p.tools.some(t => t.type === 'web_search'))).toBe(true);
  }, 120_000);
});


describe('branch.1.oxbridge: Oxford and Cambridge admissions for this school (feedback ticket 2027-01-02)', () => {
  const a3 = (r) => r.body.sections.find(s => /^A3\. Academic Performance$/.test(s.heading))?.body ?? '';
  const research = (r) => r.modelPayloads.find(p => Array.isArray(p.tools) && p.tools.some(t => t.type === 'web_search'))?.instructions ?? '';

  flagTest('branch.1.oxbridge', 'on', 'the school\'s Oxford and Cambridge figures are an area of Academic Performance and one line for the model, which is told not to repeat them; the source is named', async () => {
    const r = await runScenario('b1-caterham-independent', { env: { FEATURES: 'branch.1.oxbridge:on' } });
    const body = a3(r);
    expect(body).toContain('::phase:: Sixth form — Oxbridge admissions');
    expect(body).toMatch(/\| Applications from this school \| 278 \| 94 \|/);
    expect(body).toMatch(/\| Offers \| 83–91 \| 19–21 \|/);
    expect(body).toContain('https://www.ox.ac.uk/adstats');
    const text = research(r);
    expect(text).toContain('Oxbridge (official admissions statistics');
    expect(text).toMatch(/never repeat them and never search for other Oxbridge numbers/);
    expect(r.logs.some(l => l.event === 'oxbridge_shown')).toBe(true);
  }, 120_000);

  flagTest('branch.1.oxbridge', 'off', 'no Oxbridge area, nothing about it in the model\'s data or instructions', async () => {
    const r = await runScenario('b1-caterham-independent', { env: { FEATURES: 'branch.1.oxbridge:off' } });
    expect(a3(r)).not.toContain('Oxbridge');
    expect(JSON.stringify(r.modelPayloads)).not.toContain('Oxbridge');
    expect(r.logs.some(l => l.event === 'oxbridge_shown')).toBe(false);
  }, 120_000);
});
