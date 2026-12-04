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

/**
 * @param {object} [o]
 * @param {Record<string,string|undefined>} [o.env]   environment variables for THIS run only (e.g. { FEATURES: 'branch.3:off' }); restored afterwards
 * @param {object} [o.bodyExtras]                     extra request-body fields (e.g. { _adminKey, _features })
 * @param {string} [o.sourceIp]                       the caller's address as the Function URL reports it (requestContext.http.sourceIp)
 */
export async function runScenario(name, { model: modelOpts = {}, override, stubs, env = {}, bodyExtras = {}, sourceIp } = {}) {
  const s = SCENARIOS.find(x => x.name === name);
  if (!s) throw new Error(`unknown scenario ${name}`);
  Object.assign(process.env, ENV);
  const saved = {};
  for (const [k, v] of Object.entries({ ...(s.env ?? {}), ...env })) { saved[k] = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  resetEesLookupCache();                                   // each cassette is self-contained
  const { handler } = await import('../../index.js');
  const model = fakeModel({ branch: s.branch, ...modelOpts });
  const http = installHttp({ mode: 'replay', name, model, override, ...(stubs ? { stubs } : {}) });
  const logs = [];
  const realLog = console.log;
  console.log = (line) => { try { logs.push(JSON.parse(line)); } catch { /* not a structured log line */ } };
  let res;
  try { res = await handler(sourceIp ? { ...eventFor(s, bodyExtras), requestContext: { http: { method: 'POST', path: '/api/research', sourceIp } } } : eventFor(s, bodyExtras)); } finally {
    console.log = realLog; http.restore();
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  return {
    scenario: s,
    statusCode: res.statusCode,
    headers: res.headers ?? {},
    body: JSON.parse(res.body),
    logs,
    manifests: logs.filter(l => l.event === 'govuk_manifest'),
    modelCalls: model.calls,
    modelPayloads: model.payloads,
    unmatched: http.unmatched,
    requested: http.requested,
  };
}
