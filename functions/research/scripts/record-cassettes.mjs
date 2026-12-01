/**
 * record-cassettes.mjs — record the HTTP traffic of each acceptance scenario.
 *
 *   npm run record-cassettes                 all scenarios
 *   npm run record-cassettes -- b1-redriff   only names containing "b1-redriff"
 *
 * Runs the REAL handler with the REAL govuk.js against the live government sources and a scripted model, and saves
 * every government request to __tests__/fixtures/http/. Needs network (behind a proxy: NODE_USE_ENV_PROXY=1).
 * Never run in CI. Takes ~15 s per scenario.
 */
import { installHttp } from '../__tests__/support/http-replay.js';
import { fakeModel } from '../__tests__/support/fake-model.js';
import { SCENARIOS, eventFor, ENV } from '../__tests__/support/scenarios.js';
import { resetEesLookupCache } from '../ees-school.js';

Object.assign(process.env, ENV);
const { handler } = await import('../index.js');
const only = process.argv[2];

for (const s of SCENARIOS.filter(x => !only || x.name.includes(only))) {
  resetEesLookupCache();                       // each cassette must be self-contained (the metadata lookup is cached per process)
  const http = installHttp({ mode: 'record', name: s.name, model: fakeModel({ branch: s.branch }) });
  const realLog = console.log; console.log = () => {};       // keep the recording quiet
  let res;
  try { res = await handler(eventFor(s)); } finally { console.log = realLog; http.restore(); }
  const body = JSON.parse(res.body);
  http.save({ branch: s.branch, question: s.question });
  const kb = http.recorded.reduce((n, r) => n + r.bytes, 0) / 1024;
  console.log(`${s.name.padEnd(26)} HTTP ${res.statusCode} status=${body.status} sections=${(body.sections ?? []).length}  ${http.recorded.length} gov requests, ${kb.toFixed(0)} KB`);
}
