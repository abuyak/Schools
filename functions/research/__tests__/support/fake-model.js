/**
 * A scripted stand-in for the OpenAI Responses API (seams 5 and 6).
 *
 * It is deliberately NOT smart. It returns fixed, well-formed JSON of the right shape, so acceptance tests prove
 * our wiring (prompts assembled, calls made in the right order, output merged with the server tables, page
 * structure) and never the quality of real writing; that is what the on-demand evals are for.
 *
 * Call 1 (Quick Take) is recognised by `tool_choice: 'none'`; call 2 is the one with the web_search tool; a school-name
 * extraction call (only made when the regex finds too few names) is recognised by its instructions.
 */

const ok = (obj) => new Response(JSON.stringify({ output_text: JSON.stringify(obj), output: [], usage: { input_tokens: 100, output_tokens: 50 } }), { status: 200, headers: { 'content-type': 'application/json' } });
const err = (status, text = 'error') => new Response(JSON.stringify({ error: { message: text } }), { status, headers: { 'content-type': 'application/json' } });

const SCORECARD = [
  { dimension: 'Inspection', rating: 'strong', note: 'Top inspection grade.' },
  { dimension: 'Attainment', rating: 'good', note: 'Results above the local average.' },
];

/** Sections the AI writes, per branch, in spec order (docs/mocks/output-wiremock-branch-*.md). */
export const AI_SECTIONS = {
  prompt_branch_1: ['A2. Observations', 'A3. Observations', 'B1. Pupil Experience', 'B2. Admissions', 'B3. Extracurricular & Clubs', 'B4. Community Sentiment', 'B5. Destinations', 'C1. School Character', 'C2. Pros and Cons', 'C3. Next Steps', 'C4. Sources'],
  prompt_branch_2: ['A2. Observations', 'A3. Observations', 'A4. Observations', 'A5. Observations', 'A6. Observations', 'A7. Observations', 'B1. Pupil Experience', 'B2. Admissions', 'B3. Extracurricular & Clubs', 'B4. What Parents Say', 'B5. Where Pupils Go Next', 'C1. Head-to-Head Verdict', 'C2. Which Child Thrives Where', 'C3. Tradeoffs', 'C4. Best Next Move', 'C5. Sources'],
  prompt_branch_3: ['A1. Direct Answer', 'A3. Quick Comparison Grid', 'A4. Area Strengths & Weaknesses', 'C1. Area Scorecard', 'C2. Tradeoffs & Risks', 'C3. Best Next Moves', 'C4. Sources'],
  prompt_branch_4: ['1. Strategy', '2. Backup Routes', '3. Deadlines', 'Sources'],
};

const sectionsFor = (branch, { withB5 = false } = {}) => {
  const headings = [...(AI_SECTIONS[branch] ?? AI_SECTIONS.prompt_branch_4)];
  // like the real model, B5 comes back only when the prompt asks for it, and (as the real prompt says) it is written among the A sections
  if (withB5) headings.splice(headings.findIndex(h => /^C1\./.test(h)), 0, 'B5. Area Assessment');
  return headings.map(heading => ({ heading, body: /^B5\./.test(heading) ? '- **Safety and crime:** Scripted B5 text that is long enough to be kept.' : `- Scripted text for ${heading}.`, flag: 'none' }));
};

/**
 * @param {{branch:string, quickTake?:object|'malformed'|number, analysis?:object|'malformed'|number, planner?:object|'malformed'|number}} script
 *   planner: the tailoring plan the planner call returns (see tailoring.js validatePlan)
 *   quickTake / analysis: an object overrides the default JSON; 'malformed' returns text that is not JSON;
 *   a number returns that HTTP status (e.g. 429, 500).
 * @returns {(payload:object)=>Response} for installHttp({ model })
 */
export function fakeModel({ branch, names, quickTake, analysis, planner } = {}) {
  let analysisCalls = 0;            // `analysis` may be an ARRAY: the research call's reply on each attempt in turn (the last one repeats)
  const calls = [];
  const payloads = [];   // what each model call was sent, in order (to test what the model is fed)
  const respond = (override, dflt) => {
    if (typeof override === 'number') return err(override);
    if (override === 'malformed') return new Response(JSON.stringify({ output_text: 'this is { not json', output: [] }), { status: 200 });
    return ok(override ?? dflt);
  };
  const fn = (payload) => {
    payloads.push(payload);
    // govuk.js asks the model for school names only when the regex finds too few ("Extract ... school name(s) ...")
    if (typeof payload?.instructions === 'string' && /^Extract (all )?school name/i.test(payload.instructions)) {
      calls.push('names');
      return ok(names ?? []);
    }
    // the tailoring planner (tailoring.js) is recognised by its instructions: it returns the scripted plan, or an empty one
    if (typeof payload?.instructions === 'string' && /^You plan which facts a UK school-search answer needs/i.test(payload.instructions)) {
      calls.push('planner');
      return respond(planner, { facts: [], rank: null, not_covered: [] });
    }
    const isQuickTake = payload?.tool_choice === 'none';
    calls.push(isQuickTake ? 'call1' : 'call2');
    // like the real strict schema: a verdict comes back only if the request asked for one
    const asksForVerdict = !!payload?.text?.format?.schema?.properties?.verdict;
    if (isQuickTake) return respond(quickTake, { title: 'Scripted title', summary: 'Scripted summary.', scorecard: SCORECARD, ...(asksForVerdict ? { verdict: { headline: 'Scripted verdict: a solid choice overall.', reason: 'Scripted reason with a number, 73%.', outlook: 'positive' } } : {}) });
    // Branches 3 and 4 make a single call that returns everything
    const single = branch === 'prompt_branch_3' || branch === 'prompt_branch_4';
    const scripted = Array.isArray(analysis) ? analysis[Math.min(analysisCalls++, analysis.length - 1)] : analysis;
    return respond(scripted, single
      ? { title: 'Scripted title', summary: 'Scripted summary.', scorecard: SCORECARD, sections: sectionsFor(branch, { withB5: branch === 'prompt_branch_3' && /## B5\. Area Assessment/.test(String(payload?.instructions)) }) }
      : { sections: sectionsFor(branch) });
  };
  fn.calls = calls;
  fn.payloads = payloads;
  return fn;
}
