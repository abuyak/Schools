/**
 * eval.mjs — ON-DEMAND evaluation of the REAL model on FROZEN data. Never run in CI (costs money, non-deterministic).
 *
 *   OPENAI_API_KEY=sk-... npm run eval -- b1-redriff-primary b2-caterham-vs-ucs     # chosen scenarios
 *   OPENAI_API_KEY=sk-... npm run eval -- all                                       # every scenario (~$0.05 each)
 *   npm run eval -- --dry all                                                       # plumbing check with the scripted model
 *   (behind a proxy: NODE_USE_ENV_PROXY=1)
 *
 * The government data comes from the recorded cassettes (fixtures/http/), so the ONLY thing that varies between runs
 * is the model. For each scenario it runs the real handler and then applies the deterministic half of the eval:
 *   1. STRUCTURE  — the merged page follows the wiremock spec (known sections, in order)
 *   2. GROUNDING  — every number in the model's Part A observations appears in the data block it was given
 *                   (Part B/C are web research, so their numbers are reported, not judged)
 *   3. HEADER     — call 1 returned a title, a summary and a traffic-light scorecard in the allowed vocabulary
 * Results are printed and written to eval-results/<timestamp>.json (git-ignored). Exit code 1 if STRUCTURE or HEADER fail;
 * ungrounded numbers are warnings for a human (or a judge model) to read — a number can be right and still be flagged
 * if the model derived it. The judge-model rubric is the next layer; this is the part that needs no judge.
 */
import { mkdirSync, writeFileSync } from 'fs';
import { installHttp } from '../__tests__/support/http-replay.js';
import { fakeModel } from '../__tests__/support/fake-model.js';
import { SCENARIOS, eventFor, ENV } from '../__tests__/support/scenarios.js';
import { loadSectionOrder, checkAgainstSpec, headingId } from '../__tests__/support/wiremock-spec.js';
import { findUngroundedNumbers } from '../__tests__/support/grounding.js';
import { resetEesLookupCache } from '../ees-school.js';

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const names = args.filter(a => !a.startsWith('--'));
const chosen = names.includes('all') || !names.length ? SCENARIOS : SCENARIOS.filter(s => names.some(n => s.name.includes(n)));
const key = process.env.OPENAI_API_KEY;
if (!dry && !key) { console.error('OPENAI_API_KEY is not set (use --dry to check the plumbing with the scripted model).'); process.exit(2); }

Object.assign(process.env, ENV, key ? { OPENAI_API_KEY: key } : {});
const realFetch = globalThis.fetch;
const REAL_BASE = process.env.EVAL_OPENAI_BASE_URL ?? 'https://api.openai.com/v1';
const { handler } = await import('../index.js');
const spec2 = loadSectionOrder('output-wiremock-branch-2-v2.md');
const spec3 = loadSectionOrder('output-wiremock-branch-3-v1.md');
const RATINGS = new Set(['strong', 'good', 'mixed', 'weak', 'unknown']);
const UNNUMBERED = new Set(['Primary Sources', 'Secondary Sources']);

/** forwards the model call to the real API, using the headers the handler built */
const realModel = async (payload, url, init) => realFetch(url.replace(/^https:\/\/api\.openai\.test\/v1/, REAL_BASE), init);

const results = [];
for (const s of chosen) {
  resetEesLookupCache();
  const model = dry ? fakeModel({ branch: s.branch }) : realModel;
  const http = installHttp({ mode: 'replay', name: s.name, model });
  const real = console.log; console.log = () => {};
  const t0 = Date.now(); let res;
  try { res = await handler(eventFor(s)); } finally { console.log = real; http.restore(); }
  const body = JSON.parse(res.body);
  const ms = Date.now() - t0;

  // the data the model saw (everything it was given in call 2's instructions)
  const dataText = http.modelCalls.filter(c => c.payload?.tool_choice !== 'none').map(c => String(c.payload?.instructions ?? '')).join('\n');
  const spec = s.branch === 'prompt_branch_3' ? spec3 : s.branch === 'prompt_branch_4' ? null : spec2;

  const structure = spec ? checkAgainstSpec((body.sections ?? []).filter(x => !UNNUMBERED.has(x.heading)),
    spec, { alias: s.branch === 'prompt_branch_1' ? { A3: 'A3.1' } : (id) => (/^A3\.\d+$/.test(id) ? 'A3.1' : undefined) }) : { unknown: [], outOfOrder: [] };
  const structureOk = !structure.unknown.length && !structure.outOfOrder.length;

  const header = { title: !!body.title, summary: !!body.summary, scorecard: (body.scorecard ?? []).length > 0 && (body.scorecard ?? []).every(c => RATINGS.has(c.rating)) };
  const headerOk = header.title && header.summary && header.scorecard;

  const ungrounded = [];
  for (const sec of body.sections ?? []) {
    if (!/^A\d+\.\s*Observations/i.test(sec.heading)) continue;              // Part A observations: must come from the data
    for (const n of findUngroundedNumbers(sec.body ?? '', dataText)) ungrounded.push({ section: sec.heading, number: n.raw });
  }

  const r = { scenario: s.name, status: body.status, httpStatus: res.statusCode, ms, structureOk, structure, header, headerOk, ungrounded, unmatchedHttp: http.unmatched.length };
  results.push(r);
  console.log(`${r.scenario.padEnd(26)} ${String(r.status).padEnd(10)} ${(ms / 1000).toFixed(1).padStart(5)}s  structure ${structureOk ? 'OK ' : 'FAIL'}  header ${headerOk ? 'OK ' : 'FAIL'}  ungrounded numbers in Part A observations: ${ungrounded.length}`);
  for (const u of ungrounded.slice(0, 6)) console.log(`      ? ${u.number.padEnd(10)} in ${u.section}`);
  if (!structureOk) console.log('      structure:', JSON.stringify(structure));
}

mkdirSync('eval-results', { recursive: true });
const file = `eval-results/${new Date().toISOString().replace(/[:.]/g, '-')}${dry ? '-dry' : ''}.json`;
writeFileSync(file, JSON.stringify({ dry, results }, null, 2));
console.log(`\nwrote ${file}${dry ? '  (dry run: scripted model, not a quality result)' : ''}`);
process.exit(results.every(r => r.structureOk && r.headerOk) ? 0 : 1);
