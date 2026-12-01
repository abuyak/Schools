/**
 * Runs ONE recorded scenario through the real handler:
 *   real index.js  →  real govuk.js  →  recorded government HTTP  →  scripted model  →  real response pipeline
 * and returns everything a test needs: the response, every structured log line, the model-call order and any HTTP
 * request the cassette did not contain.
 */
import { installHttp } from './http-replay.js';
import { fakeModel } from './fake-model.js';
import { SCENARIOS, eventFor, ENV } from './scenarios.js';
import { resetEesLookupCache } from '../../ees-school.js';

export async function runScenario(name, { model: modelOpts = {}, override, stubs } = {}) {
  const s = SCENARIOS.find(x => x.name === name);
  if (!s) throw new Error(`unknown scenario ${name}`);
  Object.assign(process.env, ENV);
  resetEesLookupCache();                                   // each cassette is self-contained
  const { handler } = await import('../../index.js');
  const model = fakeModel({ branch: s.branch, ...modelOpts });
  const http = installHttp({ mode: 'replay', name, model, override, ...(stubs ? { stubs } : {}) });
  const logs = [];
  const realLog = console.log;
  console.log = (line) => { try { logs.push(JSON.parse(line)); } catch { /* not a structured log line */ } };
  let res;
  try { res = await handler(eventFor(s)); } finally { console.log = realLog; http.restore(); }
  return {
    scenario: s,
    statusCode: res.statusCode,
    body: JSON.parse(res.body),
    logs,
    manifests: logs.filter(l => l.event === 'govuk_manifest'),
    modelCalls: model.calls,
    modelPayloads: model.payloads,
    unmatched: http.unmatched,
  };
}
