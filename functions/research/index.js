import { readFileSync } from 'fs';
import { isIP } from 'net';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { suggestSchools, confidentCorrection } from './school-suggest.js';
import { plainQuotes, cleanTypedName } from './name-match.js';
import { withTitles } from './section-titles.js';
import { withOfficialSources } from './official-sources.js';
import { mattersFrom, planTailoring, applyTailoring, renderRankedList, renderWishes, forTier, coveredWords, scrubInabilityClaims, tailoringModelBlock } from './tailoring.js';
import { titleWithOwnAuthority } from './title-guard.js';
import { fetchGovDataForPrompt, renderPartA, renderPartAComparison, computeFlags, getAreaData, renderPartBArea, fetchSchoolsInArea, renderPartASchools, getOfstedData, safeFetchJson, NATIONAL_AVG, correctDeprivationRow, imdDirectionWrong } from './govuk.js';
import { fetchCrimeSummary, crimeModelBlock } from './police-uk.js';
import { buildStationRows, stationDestinations, stationsModelBlock } from './stations.js';
import { originNote, placeLabel } from './area-origin.js';
import { tidySections, hasResearchParts, missingResearchParts, repairModelTables, cleanModelSections, mergeSourceSections } from './format-fixes.js';
import { buildVerdict, areaVerdict, verdictToneMismatch } from './verdict.js';
import { areaAssessmentModelBlock, takeB5, b5Check } from './area-b5.js';
import { trelloConfig, ticketFor, createFeedbackCard, appVersion } from './feedback-tickets.js';
import { rateLimitConfig, checkLimits, limitMessage } from './rate-limit.js';
import { cleanSource } from './source-tracking.js';
import { parseInternalIps, isInternal } from './internal-traffic.js';
import { walesInQuestion, isWelshPostcode, anyWelshSchool, WALES_RESULT } from './wales.js';
import { placePhrase, resolvePlace, nearestPostcode, NEEDS_POSTCODE } from './place-lookup.js';
import { isiFor } from './isi-lookup.js';
import { paywallTier, freeAnswer } from './paywall.js';

// A research call that came back without its Part B / Part C sections is asked once more, but only while enough of the Lambda's time is left.
const CALL2_RETRY_BUDGET_MS = 70000;
/**
 * Added to the question on the second attempt when research sections came back missing: the same request again tends to give the same answer.
 * Names the sections when only some are missing; the plain wording when all of Part B and C are.
 */
const call2RetryNote = (missing, allMissing) => (allMissing || !missing?.length
  ? '[Note: your previous reply left out the Part B and Part C sections. Write every section the instructions list, in full, even if the question above asks for a short answer.]'
  : `[Note: your previous reply left out these sections: ${missing.join(', ')}. Write every section the instructions list, in full, even if the question above asks for a short answer.]`);
import { findOxbridge, addOxbridgeArea, oxbridgeModelLine } from './oxbridge.js';
import { resolveFeatures, isOn, applyPromptFeatures, publicFeatures, BRANCH_FEATURES, featureForEvent } from './features.js';
import { buildAreaSchoolRows, missingPhases, nearestOfPhases, FURTHER_MILES, fetchWalkingBatch, renderAreaSchools, areaSchoolsModelBlock, renderShortlist, shortlistModelBlock, assessArea, areaScorecard, summaryWithRealityCheck, liftChildFitOut, splitStrengthsWeaknesses, alignC1Ratings, branch3Sources, RADIUS_MILES } from './area-schools.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Resolve the .md prompt directory — co-located with the function code
const MD_ROOT = join(__dirname, '.md');

const ALLOWED_BRANCHES = [
  'prompt_branch_1',
  'prompt_branch_2',
  'prompt_branch_3',
  'prompt_branch_4',
];

const BRANCH_FILES = {
  prompt_branch_1: 'prompt_branch_1_specific_school_v2.md',
  prompt_branch_2: 'prompt_branch_2_compare_schools_v2.md',
  prompt_branch_3: 'prompt_branch_3_postcode_or_area.md',
  prompt_branch_4: 'prompt_branch_4_admissions_strategy.md',
};

// Branch 1 uses a two-call architecture:
//   Call 1 — Quick Take + scorecard (cheap, no web search)
//   Server  — Part A rendered deterministically from structured data
//   Call 2  — Part B + Part C (full model, web search)
// This file drives Call 2 for branch 1.
const BRANCH_1_BC_FILE = 'prompt_branch_1_bc_v1.md';

// Voice (feedback ticket z8HkCRTm, owner 2026-12-07): the answer never speaks as "I" or "we". One sentence, shared by every model call (both quick takes and every full prompt).
export const VOICE_RULE = `- **Voice: write in the third person, never as "I" or "we".** Do not use I, I'm, I've, me, my, we, our or us for the assistant or the service, and do not describe what you did. State what the data or sources show, in the passive or about the thing itself: "No figure was found", "The source could not be verified", "The data does not show", "The report says" (never "I could not find", "I checked", "We did not find"). A first-person word is allowed only inside a direct quotation from a source.`;

const OUTPUT_CONSTRAINTS = `
---
## Output Constraints (do not override)
- Never ask the user clarifying questions. The user has paid for this query. Instead, make the most reasonable assumptions given the question, state them briefly at the start of the first section, and produce a complete answer based on those assumptions. If the question is genuinely unanswerable (e.g. no matching schools exist), say so clearly and redirect to the closest useful answer.
- Return valid JSON only. No markdown fences, no prose outside the JSON object.
${VOICE_RULE}
- Populate the scorecard array with 4-6 key dimensions. Each item: dimension (label), rating (strong|good|mixed|weak|unknown), note (one short sentence). Do not repeat scorecard content verbatim in the sections.
- Cite each fact inline using markdown link format: [source name](url). Link a claim ONLY to a page you read that states it. Never link a search-results page (google.com/search, bing.com, duckduckgo.com and the like): a search page is not a source. For a figure from the pre-fetched block, cite the source the block names for that figure, not another page.
- For fee-paying schools always search for current fees. If not found on first search, try "[school name] fees" as a dedicated search.
- Within each section body, use \\n to separate paragraphs. Use \\n- item for bullet points and \\n1. item for numbered lists. Never write a section body as one long unbroken paragraph.
- Use the exact section heading text from the prompt (the text after ### in the prompt) as the heading field value. Do NOT create separate section objects for structural part headers like "Part A — Official Record" or "Part B — Independent Research" — these are layout labels in the prompt only, not output sections. Do NOT add or remove numeric prefixes from headings unless the prompt already includes them.
- CRITICAL: Never repeat the section heading text inside the body field. The heading is rendered separately by the UI. The body must begin with content, never with the heading repeated.
- Numbered lists (1. 2. 3.) must only be used when ORDER genuinely matters, e.g. step-by-step instructions or a ranked priority list. Use bullets (-) for options, alternatives, and unordered items. Never number sub-points under a numbered item; use indented bullets instead.
- For sections that list options (e.g. "Main Routes Or Fallback Options"): use a bold-only bullet (- **Option name**) for each option header; follow it with regular bullets for the sub-points (Why realistic / Upside / Downside). Do NOT create a numbered list for options.
- When a topic has a colon label (e.g. "11+ mechanics:", "Timing:", "Upside:"), write the label as a plain text line (no leading -) and put the details as bullet sub-points on the following lines. Never merge a label and its content into a single bullet.
- For any comparison table section, write the body as a markdown table using | col | col | syntax with a separator row of |---|---|.
- Every section object MUST include a "flag" field set to exactly one of: "red", "green", or "none". Apply the traffic-light rules below. When in doubt, use "none".
- **CRITICAL — Bullet points for observations:** Every Part A observation section (headings A2–A7 with "Observations" suffix, e.g. "A5. Observations") MUST use bullet-point format. Never write an A-section body as a prose paragraph. Each distinct finding, observation, or data point must be a separate "- " bullet. Group related bullets under bold-only bullet headers ("- **Theme name**"). A single paragraph of prose in an A-section is the most common quality failure.

## Traffic Light Rules

Apply these rules based on section content. Only inspection/performance/census/absence/finance/parentview sections receive red or green flags. Summary/verdict/sources/character/pros-cons/next-steps sections must always be "none".

**"red"** — set when the section contains a genuine concern:
- Ofsted grades section: overall grade Requires Improvement or Inadequate; any sub-grade Inadequate; safeguarding not met
- Improvement requirements section: any requirements are present (content = red by definition)
- Pupil census section: EHC plan % above 6%; FSM above 35% (primary) or 30% (secondary) without strong support evidence
- Academic performance section: any progress score descriptor "below" or "well below" national; attainment more than 10pp below national average
- Absence section: overall absence above 8.6%; persistent absence above 23.3%
- Financial/staffing section: negative in-year balance; revenue reserves below one month's spend; QTS% below comparator average
- Area profile section: IMD decile 1–3; mean household income below £35,000
- Parent View section: any metric flagged ⚠️ in the pre-fetched table
- Community/leadership section: safeguarding concerns; sudden leadership changes; supply teacher reliance

**"green"** — set when the section contains a standout positive:
- Ofsted grades section: overall grade Outstanding or Exceptional; clean sweep of top sub-grades
- Improvement requirements section: section is empty — school received Outstanding with no improvement requirements
- Academic performance section: progress score "well above" national; attainment more than 10pp above national average across core subjects
- Absence section: overall absence below 5%; persistent absence below 15%
- Financial/staffing section: healthy reserves (more than 3 months spend); QTS% above comparator average
- Parent View section: all metrics above thresholds; more than 100 responses
- Extracurricular section: exceptionally broad programme

**"none"** — everything else, including summary/verdict/character/sources sections.
`;


// ── JSON schemas ──────────────────────────────────────────────────────────────

const SCORECARD_ITEM = {
  type: 'object',
  additionalProperties: false,
  properties: {
    dimension: { type: 'string' },
    rating:    { type: 'string', enum: ['strong', 'good', 'mixed', 'weak', 'unknown'] },
    note:      { type: 'string' },
  },
  required: ['dimension', 'rating', 'note'],
};

const SECTION_ITEM = {
  type: 'object',
  additionalProperties: false,
  properties: {
    heading: { type: 'string' },
    body:    { type: 'string' },
    flag:    { type: 'string', enum: ['red', 'green', 'none'] },
  },
  required: ['heading', 'body', 'flag'],
};

// Call 1 (Quick Take): title + summary + scorecard (+ verdict while platform.verdict_block is on) — no sections
const VERDICT_ITEM = {
  type: 'object',
  additionalProperties: false,
  properties: { headline: { type: 'string' }, reason: { type: 'string' }, outlook: { type: 'string', enum: ['positive', 'mixed', 'negative'] } },
  required: ['headline', 'reason', 'outlook'],
};
const quickTakeSchema = (withVerdict) => ({
  type: 'json_schema',
  name: withVerdict ? 'school_scanner_quick_take_verdict' : 'school_scanner_quick_take',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      title:     { type: 'string' },
      summary:   { type: 'string' },
      scorecard: { type: 'array', items: SCORECARD_ITEM },
      ...(withVerdict ? { verdict: VERDICT_ITEM } : {}),
    },
    required: ['title', 'summary', 'scorecard', ...(withVerdict ? ['verdict'] : [])],
  },
});

// Call 2 (B+C): sections only — Part A is rendered server-side
const SCHEMA_BC = {
  type: 'json_schema',
  name: 'school_scanner_bc',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      sections: { type: 'array', items: SECTION_ITEM },
    },
    required: ['sections'],
  },
};

// Kept for non-branch-1 paths (branches 2, 3, 4) that still use the single-call flow
const RESPONSE_SCHEMA = {
  type: 'json_schema',
  name: 'school_scanner_answer',
  strict: true,
  schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      title:     { type: 'string' },
      summary:   { type: 'string' },
      scorecard: { type: 'array', items: SCORECARD_ITEM },
      sections:  { type: 'array', items: SECTION_ITEM },
    },
    required: ['title', 'summary', 'scorecard', 'sections'],
  },
};

// ── Quick Take prompt (Call 1) ─────────────────────────────────────────────────
const QUICK_TAKE_INSTRUCTIONS = `You are School Scanner, an AI school advisor.

Pre-fetched government data for the school is appended at the end of this message.

<!-- if:platform.verdict_block -->
Your task — produce exactly four things:
<!-- /if:platform.verdict_block -->
<!-- if:!platform.verdict_block -->
Your task — produce exactly three things:
<!-- /if:!platform.verdict_block -->

1. **title**: The school's official name and local authority in parentheses, e.g. "Riverside Primary School (Southwark)". Copy the name and LA verbatim from the pre-fetched block — never from the parent's question.

2. **summary**: Two short paragraphs separated by a blank line: first what this school looks like overall and who it suits best; then the single most important watchout. No headings. If the parent described their child, add a one-line fit verdict at the end.

3. **scorecard**: 3–6 key dimensions that have actual data. For each: a short dimension label, a rating (strong / good / mixed / weak / unknown), and a one-sentence note backed by a number from the pre-fetched block.

<!-- if:platform.verdict_block -->
4. **verdict**: **headline** is ONE plain sentence of at most 14 words that answers the parent's question directly, for example "A solid, well-run primary, especially for maths" or "Not a good fit for a child who needs specialist SEN support". No hedging and no school name. **reason** is ONE sentence of at most 25 words giving the single most important evidence, with a number from the pre-fetched block. If the parent described their child, the headline says how well the school fits THAT child. It must agree with the scorecard. **outlook** is how the headline reads for THIS parent: positive if it is good news for them, negative if it says the school is a poor or risky fit for them, otherwise mixed.
<!-- /if:platform.verdict_block -->

Rules:
- Use ONLY the pre-fetched block. Do not search the web.
- Area figures (deprivation decile, income, ethnicity, qualifications, house prices) describe the NEIGHBOURHOOD around the school's postcode, not the school or its pupils, and each covers a different size of area. Write "the neighbourhood around the school is in IMD decile 7", never "the school sits in IMD decile 7".
- IMD decile runs 1 (MOST deprived 10% of England) to 10 (LEAST deprived 10%). A HIGH decile (8-10) is a positive for the neighbourhood and is never a watchout; never call decile 8-10 "deprived". Decile 1-3 is the concern. The block states which it is in words: copy that, never infer it from the number.
- Boarding: if the block gives the register's "Boarders" line, it is authoritative. "No boarders" means a DAY school: never call it a boarding or "day and boarding" school.
- If the data block carries a note that independent schools' GCSE figures are not comparable, obey it: never rate, rank or pick a winner on Attainment 8, English & maths or EBacc for those schools.
- Use the official school name and local authority exactly as they appear in the pre-fetched block.
- Do not generate any Part A, Part B, or Part C sections.
- Never ask clarifying questions.
${VOICE_RULE}
- **Never include a dimension where the data is missing, NaN, or "not retrieved."** If Ofsted data exists, include it. If attendance data exists, include it. If financial data shows NaN or —, skip it. Build the scorecard from what's available, not from a fixed template. A scorecard with 3 well-supported dimensions is better than 5 with gaps.
`;

// The paywall's FREE answer for Branch 3 (an area): a title and a short summary from the pre-fetched data only, no web search. The scorecard and the
// verdict are computed from the table by code (areaScorecard, areaVerdict), so the model is told to leave the scorecard empty.
const AREA_QUICK_TAKE_INSTRUCTIONS = `You are School Scanner, an AI school advisor.

Pre-fetched government data for the area (the nearby schools table, area figures, crime and transport) is appended at the end of this message.

Your task: produce exactly three things:

1. **title**: "Schools near [the place or postcode the parent asked about]", in plain words.

2. **summary**: Two short paragraphs separated by a blank line: first how strong a hunting ground this area is for the parent's question (primary or secondary, the child they described, what they said matters), in 2-3 sentences that name the strongest schools from the table; then the single most important watchout. No headings. Answer the parent's own question first.

3. **scorecard**: an EMPTY list. (The scorecard is computed from the table elsewhere.)

Rules:
- Use ONLY the pre-fetched data. Do not search the web.
- Copy the bands and numbers in the schools table exactly as given: never re-score, re-rank or contradict them, and never invent a figure that is not there. A school marked LONG DETOUR is much further on foot than it looks: never call it close.
- Area figures describe the NEIGHBOURHOOD around the postcode, not any school. IMD decile runs 1 (MOST deprived 10% of England) to 10 (LEAST deprived 10%): a high decile is a positive and never a watchout.
- Admissions rules, oversubscription and catchments have NOT been checked: do not say how easy or hard it is to get in, and do not name a "best" school as if admission were likely.
- Use the official school names exactly as they appear in the data.
- Do not write any sections. Never ask clarifying questions.
${VOICE_RULE}
`;

// Call 1 (Quick Take) for Branch 2 comparison — title, summary, scorecard only,
// no web search. Uses condensed comparison data (~500 chars).
const QUICK_TAKE_COMPARISON_INSTRUCTIONS = `You are School Scanner, an AI school advisor.

Pre-fetched government data comparing the schools is appended at the end of this message.

<!-- if:platform.verdict_block -->
Your task — produce exactly four things:
<!-- /if:platform.verdict_block -->
<!-- if:!platform.verdict_block -->
Your task — produce exactly three things:
<!-- /if:!platform.verdict_block -->

1. **title**: "[School A] vs [School B]" — use the official names from the pre-fetched data.

2. **summary**: Two short paragraphs separated by a blank line: first which school is the stronger choice and why (1–2 sentences); then the single most important caveat. No headings. If the parent described their child, say which school fits that child better. Be direct — no throat-clearing.

3. **scorecard**: 3–6 comparison dimensions backed by actual data. For each: a short dimension label, a rating (strong / good / mixed / weak / unknown), and a one-sentence note with a number from the pre-fetched block.

<!-- if:platform.verdict_block -->
4. **verdict**: **headline** is ONE plain sentence of at most 14 words naming the better choice for THIS parent, for example "Reigate Parish is the better choice for your daughter", or "Too close to call on the official data". **reason** is ONE sentence of at most 25 words naming the decisive factor and where the other school is stronger. If either school is independent, never pick a winner on GCSE, Attainment 8 or EBacc results. If the parent described their child, the headline says which school fits THAT child. **outlook** is positive if there is a clear better choice, mixed if it is close or the data cannot separate them, negative only if neither school suits the parent.
<!-- /if:platform.verdict_block -->

Rules:
- Use ONLY the pre-fetched comparison data. Do not search the web.
- If the data block carries a note that independent schools' GCSE figures are not comparable, obey it: never rate, rank or pick a winner on Attainment 8, English & maths or EBacc for those schools.
- Use the official school names exactly as they appear in the pre-fetched block.
- Do not generate any sections (no Verdict, no Comparison Table, no What Matters Most).
- Never ask clarifying questions.
- If the parent asked about a specific concern (SEN, sports, arts, faith, etc.), that concern must appear in the scorecard IF data exists.
${VOICE_RULE}
- **Never include a dimension where data is missing for either school.** If KS2 results aren't in the pre-fetched block, don't create a "Primary outcomes" row. If SEN data is missing, skip it. A scorecard with 3 solid data-backed dimensions is far better than 5 with gaps and question marks. Only rate what you can see.
`;


/**
 * One reminder retry when research sections are missing (all of them, or some the branch must return) and there is time. Keeps the better
 * reply: the retry is used unless it is missing MORE. `send(note)` makes the request.
 * @returns {Promise<object>} the Responses API reply to use
 */
async function retryMissingResearch({ response, branch, t0, send }) {
  const sections = parseOpenAIResponse(response).sections ?? [];
  const missing = missingResearchParts(sections, branch);
  if (!missing.length || Date.now() - t0 >= CALL2_RETRY_BUDGET_MS) return response;
  log('call2_missing_parts', { branch, attempt: 1, missing, headings: sections.map(sec => String(sec?.heading ?? '').slice(0, 40)) });
  try {
    const again = await send(call2RetryNote(missing, !hasResearchParts(sections)));
    if (!again?.ok) return response;
    const next = await again.json();
    return missingResearchParts(parseOpenAIResponse(next).sections ?? [], branch).length <= missing.length ? next : response;
  } catch (err) {
    // the retry failing (timeout, network) must never cost the reply we already have
    log('call2_retry_failed', { branch, reason: String(err?.name ?? 'error').slice(0, 40) });
    return response;
  }
}

/**
 * The school names the page sends in `schools` (the text of its own boxes), or null when absent or unusable (then the names are found in the
 * question text, as for any other caller). Branch 2 needs two, Branch 1 one; each at most 100 characters; anything else is ignored.
 */
export function explicitSchoolNames(body, branch) {
  const raw = body?.schools;
  if (!Array.isArray(raw)) return null;
  const want = branch === 'prompt_branch_2' ? 2 : branch === 'prompt_branch_1' ? 1 : 0;
  if (!want) return null;
  const names = raw.slice(0, want).map(x => (typeof x === 'string' ? cleanTypedName(x) : '')).filter(n => n && n.length <= 100);
  return names.length === want ? names : null;
}

/**
 * The government lookup for Branch 1 or 2, with one extra step: a name that found no school but is plainly a misspelling of ONE register school
 * ("redriff primaery school") is corrected and looked up again. Only a confident match is used (school-suggest.js confidentCorrection); anything
 * less sure stays a "did you mean" for the visitor. The corrected name replaces the typed one in the question the model sees, and the answer says
 * what was done (requestCorrections, in okResponse). Feature branch.N.name_autocorrect.
 */
async function lookupSchools({ body, branch, features, apiKey, baseUrl, model }) {
  const names = explicitSchoolNames(body, branch);
  const first = await fetchGovDataForPrompt(body.question, branch, apiKey, baseUrl, model, { names });
  if (!isOn(features, `${BRANCH_FEATURES[branch]}.name_autocorrect`)) return first;
  const fixes = [];
  for (const s of first?.schools ?? []) {
    if (s.identity?.urn || s.lookupOutcome?.fetchFailed || !s.input) continue;
    const c = confidentCorrection(s.input);
    if (c) fixes.push({ typed: String(s.input), official: c.name, urn: c.urn });
  }
  if (!fixes.length) return first;
  let question = body.question;
  for (const f of fixes) question = question.replace(new RegExp(f.typed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), f.official);
  const fixedNames = names ? names.map(n => fixes.find(f => f.typed === n)?.official ?? n) : null;
  const again = await fetchGovDataForPrompt(question, branch, apiKey, baseUrl, model, { names: fixedNames });
  const found = (r) => (r?.schools ?? []).filter(x => x.identity?.urn).length;
  if (found(again) <= found(first)) return first;               // the correction found nothing new: leave things as they were
  body.question = question;
  requestCorrections = fixes.map(f => ({ typed: f.typed, official: f.official }));
  log('name_autocorrect', { branch, corrected: fixes.map(f => ({ typed: f.typed.slice(0, 100), urn: f.urn })) });
  return again;
}

function validatePayload(body) {
  const errors = [];

  if (!body.branch) {
    errors.push('Missing branch.');
  } else if (!ALLOWED_BRANCHES.includes(body.branch)) {
    errors.push('Branch is not supported.');
  }

  if (!body.question) {
    errors.push('Missing question.');
  } else if (typeof body.question !== 'string' || body.question.trim() === '') {
    errors.push('Question is required.');
  } else if (body.question.length > 600) {
    errors.push('Question must be 600 characters or fewer.');
  }

  return errors;
}

/** Today's date for the model (UK), at the end of its instructions: without it a past open day is presented as the "next" one. */
export const todayLine = (now = new Date()) => `\n\n## Today's date\nToday is ${now.toLocaleDateString('en-CA', { timeZone: 'Europe/London' })} (UK). A date before today is in the past: never present it as upcoming.`;

function getBranchInstructions(branch, promptFile) {
  // If a specific file is requested (admin test), validate and use it.
  // Otherwise fall back to the branch default.
  let file;
  if (promptFile) {
    // Security: allow only safe filenames (no path traversal)
    if (!/^[\w\s()-]+\.md$/.test(promptFile)) throw new Error('Invalid prompt file name.');
    file = promptFile;
  } else {
    file = BRANCH_FILES[branch];
    if (!file) throw new Error(`Unknown branch: ${branch}`);
  }
  const prompt = readFileSync(join(MD_ROOT, file), 'utf8');
  return prompt + OUTPUT_CONSTRAINTS + todayLine();
}

// Returns the Call 2 (B+C) instructions for branch 1.
// Admin can override with a custom file via _promptFile.
function getBCInstructions(promptFile) {
  let file;
  if (promptFile) {
    if (!/^[\w\s()-]+\.md$/.test(promptFile)) throw new Error('Invalid prompt file name.');
    file = promptFile;
  } else {
    file = BRANCH_1_BC_FILE;
  }
  const prompt = readFileSync(join(MD_ROOT, file), 'utf8');
  return prompt + OUTPUT_CONSTRAINTS + todayLine();
}

// Strip AI search result markers (turn0search2, turn1view0, etc.) that
// gpt-5.4-mini sometimes leaks into section bodies. Only runs of SPACES and tabs are collapsed (what a removed marker leaves behind): line breaks
// are kept. They used to be collapsed too (`\s{2,}` matched a blank line), which glued the paragraph after a table onto the table's last row as an
// extra cell (feedback ticket: the Head-to-Head Verdict's "Destinations" row had 4 cells) and ran paragraphs and a closing sentence together.
export function cleanBody(text) {
  return (text ?? '').replace(/\.?turn\d+(?:search|view)\d+\.?/gi, '').replace(/[ \t]{2,}/g, ' ').trim();
}

// Strip markdown heading prefixes (##, ###, #, ####) from section headings
// so that "## A2. Observations" becomes "A2. Observations".
export function cleanHeading(h) {
  return (h ?? '').replace(/^#{1,4}\s+/, '').trim();
}

export function parseOpenAIResponse(apiResponse) {
  // Extract text from output_text or output[].content[].text
  let outputText = apiResponse.output_text ?? null;

  if (!outputText && Array.isArray(apiResponse.output)) {
    const fragments = [];
    for (const item of apiResponse.output) {
      if (Array.isArray(item.content)) {
        for (const c of item.content) {
          if (c.text?.trim()) fragments.push(c.text);
          else if (c.output_text?.trim()) fragments.push(c.output_text);
        }
      }
    }
    if (fragments.length) outputText = fragments.join('\n');
  }

  if (!outputText?.trim()) {
    return { status: 'upstream_invalid_format', httpStatus: 502, title: 'Unexpected upstream response', summary: 'The research provider returned an empty response where structured JSON was expected.', scorecard: [], sections: [] };
  }

  // Strip markdown fences the model sometimes wraps around JSON
  let clean = outputText.trim();
  if (/^```(?:json)?\s*\n/.test(clean)) {
    clean = clean.replace(/^```(?:json)?\s*\n/, '').replace(/\n```\s*$/, '').trim();
  }
  if (!clean.startsWith('{')) {
    const brace = clean.indexOf('{');
    if (brace >= 0) clean = clean.slice(brace);
  }

  let parsed;
  try {
    parsed = JSON.parse(clean);
  } catch {
    return { status: 'upstream_invalid_format', httpStatus: 502, title: 'Unexpected upstream response', summary: 'The research provider returned a response that did not match the expected JSON format.', scorecard: [], sections: [{ heading: 'Raw output (first 400 chars)', body: outputText.slice(0, 400), flag: 'none' }] };
  }

  // Collect web search sources
  const sources = [];
  for (const item of (apiResponse.output ?? [])) {
    if (item.type === 'web_search_call' && item.action?.sources) {
      for (const s of item.action.sources) {
        if (s.url) sources.push({ heading: s.title || s.url, body: s.url });
      }
    }
  }

  // Rename model's "Sources" section to "Primary Sources"
  // Heading/body cleanup is now handled by module-level cleanHeading/cleanBody
  const sections = (parsed.sections ?? []).map(s => ({ ...s, heading: cleanHeading(s.heading), body: cleanBody(s.body) }));

  let primarySourcesBody = null;
  for (const s of sections) {
    if (/^sources?$/i.test(s.heading)) {
      s.heading = 'Primary Sources';
      primarySourcesBody = s.body;
      break;
    }
  }

  // Append secondary sources not already cited in any section body
  if (sources.length) {
    const allBodies = sections.map(s => s.body).filter(Boolean).join(' ');
    const secondary = sources
      .filter(s => !allBodies.includes(s.body))
      .map(s => `[${s.heading}](${s.body})`);
    if (secondary.length) {
      sections.push({ heading: 'Secondary Sources', body: secondary.join('\n'), flag: 'none' });
    }
  }

  return {
    status: 'completed',
    httpStatus: 200,
    title: parsed.title ?? '',
    summary: parsed.summary ?? '',
    scorecard: parsed.scorecard ?? [],
    ...(parsed.verdict ? { verdict: parsed.verdict } : {}),
    sections,
  };
}

function errorResponse(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, _v: '2026-05-18-p2-v2' }),
  };
}

/** The response with its several sources sections made one (format-fixes.js mergeSourceSections). */
const mergeSourcesIn = (body) => (Array.isArray(body?.sections) ? { ...body, sections: mergeSourceSections(body.sections) } : body);

/** Says what was corrected, at the top of the summary of an answer that was written for the corrected name. */
const correctionNote = (fixes) => fixes.map(f => `Showing results for **${f.official}**. You typed "${String(f.typed).replace(/[<>`*_\[\]|"]/g, '')}".`).join(' ');

function okResponse(body) {
  const note = requestCorrections.length && (body.status === 'completed' || body.status === 'partial') && typeof body.summary === 'string' ? correctionNote(requestCorrections) : '';
  return {
    statusCode: body.httpStatus ?? 200,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...withTitles(repairModelTables(mergeSourcesIn(cleanModelSections(note ? { ...body, summary: `${note}\n\n${body.summary}` } : body)))), _v: '2026-05-18-p2-v2' }),     // every section also carries a plain `title` for the reader (no A/B/C prefix or number)
  };
}

/**
 * The answer when no school could be matched (a misspelling GIAS cannot place, an unknown name, or the register not
 * answering). The model is NOT called: with no data block it invents a school ("I'm treating this as Dunmow St Mary's...").
 * Used by Branch 1 and Branch 2; `schools` is fetchGovDataForPrompt's list (an entry per name asked for).
 */
export function schoolNotFoundResult(schools = []) {
  const asked = schools.map(x => String(x.input ?? '').replace(/[<>`*_\[\]|]/g, '').trim()).filter(Boolean).slice(0, 3);
  const registerDown = schools.some(x => x.lookupOutcome?.fetchFailed);
  const named = asked.length ? asked.map(n => `"${n}"`).join(' or ') : 'that school';
  if (registerDown) {
    return {
      status: 'school_not_found', reason: 'register_unavailable',
      title: "The school register could not be reached",
      summary: `The government school register (Get Information About Schools) did not answer, so ${named} could not be looked up. No answer has been written, because without the official record it would be a guess. Please try again in a minute.`,
      sections: [],
    };
  }
  // Likely misspellings: the closest open schools by name, offered (never picked) so the visitor can retype the right one.
  const suggestions = [];
  for (const n of asked) for (const x of suggestSchools(n)) if (!suggestions.some(y => y.urn === x.urn)) suggestions.push(x);
  const didYouMean = suggestions.slice(0, 3).map(x => `- **${x.name}**${[x.la, x.postcode].filter(Boolean).length ? ` (${[x.la, x.postcode].filter(Boolean).join(', ')})` : ''}`);
  return {
    status: 'school_not_found', reason: 'no_match',
    title: "School not found",
    suggestions: suggestions.slice(0, 3).map(x => ({ name: x.name, urn: x.urn, la: x.la, postcode: x.postcode })),
    summary: `${named[0].toUpperCase() + named.slice(1)} could not be matched to a school in the government register (Get Information About Schools), so no answer has been written: without the official record it would be a guess.`
      + (didYouMean.length ? `\n\n**Did you mean:**\n${didYouMean.join('\n')}\n\nType the full name to ask about it.` : ''),
    sections: [{
      heading: 'What to try',
      body: ['- Check the spelling of the name.',
        '- Add the town or the postcode, for example "Reigate Grammar School, Reigate" or "Redriff Primary SE16 6SS".',
        '- Use the school\'s official name as it appears on its website or on [get-information-schools.service.gov.uk](https://get-information-schools.service.gov.uk).'].join('\n'),
    }],
  };
}

// The visitor's address, for the log lines of a question and of feedback, ONLY when the feature platform.log_ip is on (it is off by default:
// an address is personal data). Set once per request after the features are known; one request runs at a time in a Lambda instance.
let requestIp = null;
// An admin-keyed request that says `_smoke: true` (the post-deploy live tests) is marked in every log line, so the analytics can leave it out. Without the admin key the field does nothing.
let requestSmoke = false;
// Where this visit came from (source-tracking.js: utm tags and the referring site's name, cleaned), put on the question's log line so the dashboard can count
// questions and visitors by source. Set per request, and only while platform.analytics is on.
let requestSource = {};
let requestInternal = false;       // our own visit or test call (internal-traffic.js): marked `internal: true` on its log lines so the dashboards can leave it out
let requestTier = null;            // 'free' | 'unlock' while the paywall is on for this request (logged on research_request lines); null otherwise
let requestCorrections = [];       // school names corrected for THIS request ([{typed, official}]): the answer's summary says so (okResponse)
const SOURCE_LOG_EVENTS = new Set(['research_request']);
const IP_LOG_EVENTS = new Set(['research_request', 'feedback']);
/** Is this caller us? (the address list from INTERNAL_IPS, or the utm_source=internal tag). The address is only compared, never logged here. */
const internalCaller = (event, src) => {
  const ip = event?.requestContext?.http?.sourceIp;
  return isInternal({ ip: typeof ip === 'string' && isIP(ip) ? ip : null, utmSource: cleanSource(src).utm_source, ips: parseInternalIps(process.env.INTERNAL_IPS) });
};
const addressFor = (event, flags) => {
  if (!isOn(flags, 'platform.log_ip')) return null;
  const ip = event?.requestContext?.http?.sourceIp;
  return typeof ip === 'string' && isIP(ip) ? ip : null;      // only a real address: nothing else a caller could put there is logged
};
function log(event, props = {}) {
  console.log(JSON.stringify({ event, ts: new Date().toISOString(), ...(requestIp && IP_LOG_EVENTS.has(event) ? { ip: requestIp } : {}), ...(requestSmoke ? { smoke: true } : {}), ...(SOURCE_LOG_EVENTS.has(event) ? requestSource : {}), ...(requestInternal && IP_LOG_EVENTS.has(event) ? { internal: true } : {}), ...(requestTier && event === 'research_request' ? { tier: requestTier } : {}), ...props }));
}

// Normalises the C1 table when the AI outputs it without markdown pipes.
// The AI often strips pipes and appends the summary paragraph to the last
// table row, creating a phantom 4th column. This rewrites the body into
// proper pipe-delimited markdown with the summary separated.
// Normalises Branch 2 comparison tables when the AI outputs them without pipes.
// Handles all Part A/A1-A7 and C1 sections. Strips "Assumption:" preambles,
// converts whitespace-separated rows to proper |...|...|...| markdown, and
// splits off analysis paragraphs that were appended to the last table row.
export function normaliseComparisonTable(sections, schoolNames) {
  if (!schoolNames || schoolNames.length < 2) return sections;

  const shortNames = schoolNames.map(n => {
    const parts = n.split(/\s+/);
    return parts.slice(0, Math.min(3, parts.length)).join(' ');
  });

  for (const s of sections) {
    const body = s.body || '';
    const lines = body.split('\n');
    const hasPipes = lines.some(l => l.trim().startsWith('|'));

    // If already pipe-delimited, just strip any preamble and fix column overflow
    if (hasPipes) {
      const out = [];
      let started = false;
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) { if (started) out.push(''); continue; }
        if (!started && !trimmed.startsWith('|')) {
          // Preamble before the table — skip
          if (/^(Assumption|Note|Based on|Given|You asked|The parent|This comparison|We are comparing)/i.test(trimmed)) continue;
          out.push(trimmed);
          continue;
        }
        if (trimmed.startsWith('|')) {
          started = true;
          const cells = trimmed.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
          // Determine expected columns from first data row after header/separator
          const isSeparator = /^[-:| ]+$/.test(cells.join(''));
          if (!isSeparator && cells.length > 2 && cells[cells.length - 1] && cells[cells.length - 1].length > 80) {
            // Last cell is very long — likely a verdict paragraph appended to the table
            const keep = cells.slice(0, cells.length - 1);
            const overflow = cells[cells.length - 1];
            out.push('| ' + keep.join(' | ') + ' |');
            out.push('');
            out.push(overflow);
            started = false;
          } else {
            out.push(trimmed);
          }
        } else if (started) {
          // Non-pipe line inside a table — end the table and push as separate paragraph
          out.push('');
          out.push(trimmed);
          started = false;
        } else {
          out.push(trimmed);
        }
      }
      s.body = out.join('\n');
      continue;
    }

    // No pipes — try whitespace-to-pipe conversion
    // Detect comparison tables (Dimension + school names) or C1 verdict tables (Dimension + Winner)
    const hasTableHeader = lines.some(l => {
      const t = l.trim();
      return (/\bDimension\b/i.test(t) && /\bWinner\b/i.test(t)) ||  // C1 verdict table
             (/\bDimension\b/i.test(t) && shortNames.some(n => t.includes(n)));  // comparison table
    });
    if (!hasTableHeader) continue;

    const out = [];
    let inTable = false;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) { if (inTable) out.push(''); continue; }

      if (/\bDimension\b/i.test(trimmed) && shortNames.some(n => trimmed.includes(n))) {
        inTable = true;
        const cols = splitColumns(trimmed, 3);
        out.push('| ' + cols.join(' | ') + ' |');
        out.push('|---:|---:|---:|');
        continue;
      }
      if (/^\|?\s*[-:| ]+\s*\|?$/.test(trimmed)) continue;
      if (!inTable) {
        if (/^(Assumption|Note|Based on|Given)/i.test(trimmed)) continue;
        out.push(trimmed);
        continue;
      }
      const cols = splitColumns(trimmed, 2);
      if (cols.length >= 2) {
        out.push('| ' + cols.slice(0, 3).join(' | ') + ' |');
        if (cols.length > 3) {
          const overflow = cols.slice(3).join(' ').trim();
          if (overflow.length > 40) { out.push(''); out.push(overflow); inTable = false; }
        }
      } else {
        out.push(''); out.push(trimmed); inTable = false;
      }
    }
    s.body = out.join('\n');
  }
  return sections;
}

// Splits a whitespace-separated line into columns by looking for gaps of 2+ spaces.
// Preserves content with single spaces within a cell.
// Skips leading whitespace (no empty first column) and trailing whitespace.
function splitColumns(line, minCols) {
  const trimmed = line.trim();
  // Find split positions within the trimmed line: sequences of 2+ spaces
  const splits = [];
  const re = /\s{2,}/g;
  let m;
  while ((m = re.exec(trimmed)) !== null) {
    splits.push({ start: m.index, end: m.index + m[0].length });
  }

  if (splits.length < 1) return [trimmed];

  const cols = [];
  let pos = 0;
  for (const s of splits) {
    cols.push(trimmed.slice(pos, s.start).trim());
    pos = s.end;
  }
  // Last column: everything after the final split
  if (pos < trimmed.length) {
    cols.push(trimmed.slice(pos).trim());
  }

  return cols.length >= 2 ? cols : [trimmed];
}

export function normaliseC1Table(sections) {
  for (const s of sections) {
    if (!s.heading?.startsWith('C1.')) continue;
    const body = s.body || '';
    const lines = body.split('\n');

    // Detect: header row contains "Dimension" and "Evidence level"
    const hasC1Header = lines.some(l => /\bDimension\b/i.test(l) && /\bEvidence\s*level\b/i.test(l));
    if (!hasC1Header) continue;

    const out = [];
    let summaryPara = null;
    let inTable = false;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) { out.push(''); continue; }

      // Detect the C1 table header row
      if (/\bDimension\b/i.test(trimmed) && /\bEvidence\s*level\b/i.test(trimmed)) {
        // Use the fixed line for the table, but keep original trimmed for header detection
        if (out.length && out[out.length - 1] !== '') out.push('');           // the model runs its intro sentence straight onto the table: a table needs its own paragraph
        inTable = true;
        out.push('| Dimension | Evidence level | Notes |');
        out.push('|---|---|---|');
        continue;
      }

      // Separator row — skip (we add our own)
      if (/^\|?\s*[-:| ]+\s*\|?$/.test(trimmed)) continue;

      if (inTable) {
        // Accept optional **bold** around the evidence keyword.
        // Require the keyword to be flanked by 2+ spaces or a pipe — columnar layout,
        // not prose like "academically strong".
        const evidenceMatch = trimmed.match(
          /(?:^|\s{2,}|\|\s*)(?:\*\*)?(Strong|Present|Not\s*evident|Mixed|Weak)(?:\*\*)?(?=\s{2,}|\s*\|)/i
        );
        if (evidenceMatch) {
          const evidenceLevel = evidenceMatch[1];
          // Position the keyword within trimmed. Use the full match boundaries so
          // that ** markers around the keyword are consumed and don't leak into notes.
          const kwOffsetInMatch = evidenceMatch[0].indexOf(evidenceLevel);
          const kwStart = evidenceMatch.index + kwOffsetInMatch;
          const matchEnd = evidenceMatch.index + evidenceMatch[0].length;  // past closing **

          // Everything before the evidence level = dimension name
          let dimension = trimmed.slice(0, kwStart).trim();
          dimension = dimension.replace(/^[\s|]+/, '').replace(/[\s|]+$/, '');
          dimension = dimension.replace(/\*\*|__/g, '').trim();                   // the model bolds some dimension names and not others: the page styles the column the same on every row

          // Everything after the full match (after any closing **) = notes
          let notes = trimmed.slice(matchEnd).trim();
          notes = notes.replace(/^[\s|]+/, '').replace(/[\s|]+$/, '');

          // If notes is too long (>200 chars) or contains sentence-like text
          // that looks like a summary paragraph, split it off
          const sentences = notes.match(/[^.!?]+[.!?]+/g) || [];
          if (sentences.length >= 2) {
            const firstSentence = sentences[0] || '';
            const rest = sentences.slice(1).join(' ').trim();
            if (rest.length > 100 && /\b(child|pupil|student|family|parent|school|thrive|struggle|fit|suits)\b/i.test(rest)) {
              notes = firstSentence.trim();
              summaryPara = rest;
            }
          }

          // Also detect when notes clearly runs into a summary (no sentence boundary)
          if (!summaryPara && notes.length > 250) {
            const summaryMatch = notes.match(/\b(A child|This school suits|Pupils who|Children who|Overall,|In summary,)/i);
            if (summaryMatch) {
              summaryPara = notes.slice(summaryMatch.index).trim();
              notes = notes.slice(0, summaryMatch.index).trim();
            }
          }

          out.push(`| ${dimension} | ${evidenceLevel} | ${notes} |`);
        } else if (summaryPara) {
          // Non-table line after table — treat as summary continuation
          summaryPara = summaryPara + ' ' + trimmed.replace(/^[\s|]+/, '');
        } else if (/\b(child|pupil|student|family|parent|thrive|struggle|fit|suits|school)\b/i.test(trimmed) && trimmed.length > 80) {
          // Long prose line — likely the summary paragraph
          // Strip leading pipe/whitespace, then strip any citation prefix like "[Source](url) | "
          summaryPara = trimmed.replace(/^[\s|]+/, '').replace(/^\[[^\]]+\]\([^)]+\)\s*\|\s*/, '');
        } else {
          // Short line that didn't match evidence: keep it as-is rather than dropping
          out.push(trimmed);
        }
      } else {
        out.push(trimmed);
      }
    }

    // End the table
    out.push('');

    // Append the summary paragraph if extracted
    if (summaryPara) {
      out.push(summaryPara.trim());
    } else {
      // Fallback: if no summary was extracted, add a placeholder note
      out.push('_Summary not extracted — see Pros and Cons below._');
    }

    s.body = out.join('\n');
  }
  return sections;
}

// Adds _partLabel to the first section of each part (A1, B1, C1).
// The UI uses this to render a divider row directly above the section.
export function tagPartLabels(sections) {
  const PART_LABELS = {
    'A1.': 'Part A — Official Record',
    'B1.': 'Part B — Independent Research',
    'C1.': 'Part C — Verdict & Synthesis',
  };
  for (const s of sections) {
    if (s._partLabel) continue; // already labelled (e.g. by server-rendered Part B)
    for (const [prefix, label] of Object.entries(PART_LABELS)) {
      if (s.heading?.startsWith(prefix)) { s._partLabel = label; break; }
    }
  }
  return sections;
}

// Merges Call 2 output with server-rendered Part A sections.
//
// Sections whose headings match /^A\d+\. / (e.g. "A6. Verdict", "A5. Observations")
// are spliced in immediately after their corresponding data section (e.g. "A6. Academic
// Performance"). Everything else (B and C sections) is appended at the end.
//
// The match is on the numeric prefix only — "A6." matches "A6. Academic Performance"
// regardless of the rest of the heading.
export function interleaveVerdicts(partASections, call2Sections) {
  // Partition call2 sections into Part-A verdicts vs B/C sections
  const aVerdicts = [];
  const bcSections = [];
  for (const s of call2Sections) {
    if (/^A\d+\./i.test(s.heading ?? '')) {
      aVerdicts.push(s);
    } else {
      bcSections.push(s);
    }
  }

  if (!aVerdicts.length) return [...partASections, ...bcSections];

  // Sort verdicts by section number so insertion order is predictable
  aVerdicts.sort((a, b) => {
    const na = parseInt(a.heading.match(/^A(\d+)/i)?.[1] ?? '0', 10);
    const nb = parseInt(b.heading.match(/^A(\d+)/i)?.[1] ?? '0', 10);
    if (na !== nb) return na - nb;
    const ks = (h) => parseInt(/^A\d+\.\s*KS(\d)\b/i.exec(h)?.[1] ?? '0', 10);          // "A3. KS2 Observations" before "A3. KS4 ...": stage order
    return ks(a.heading) - ks(b.heading);
  });

  // Build result by inserting each verdict after its matching data section
  const result = [...partASections];
  let offset = 0; // tracks insertions so indices stay valid

  for (const verdict of aVerdicts) {
    const prefix = verdict.heading.match(/^A\d+/i)?.[0]; // e.g. "A6"
    if (!prefix) { result.push(verdict); offset++; continue; }

    // Find the last data section whose heading starts with this prefix
    let insertAfterIdx = -1;
    for (let i = 0; i < result.length; i++) {
      if (result[i].heading?.startsWith(prefix + '.')) insertAfterIdx = i;
    }

    if (insertAfterIdx >= 0) {
      result.splice(insertAfterIdx + 1, 0, verdict);
      offset++;
    } else {
      // No matching data section (e.g. A5 absence / A6 finance for independent schools, which publish neither).
      // Keep the observation in numeric position, before the first section with a higher A-number. It used to be
      // appended after the last Part A section, so "A5. Observations" and "A6. Observations" dangled after A7.
      const n = parseInt(prefix.slice(1), 10);
      const at = result.findIndex(sec => { const m = sec.heading?.match(/^A(\d+)/i); return m && parseInt(m[1], 10) > n; });
      if (at >= 0) result.splice(at, 0, verdict); else result.push(verdict);
    }
  }

  return [...result, ...bcSections];
}

/**
 * Strip orphan observation sections (e.g. "A8. Observations" when only A1–A7
 * data sections exist) and ensure every data section A2–A7 has a matching
 * observation slot, inserting an empty placeholder if the AI omitted one.
 */
export function enforceObservations(sections, partADataSections) {
  let dupesDropped = 0;
  const dataPrefixes = new Set(
    partADataSections
      .map(s => s.heading?.match(/^(A\d+)\./)?.[1])
      .filter(Boolean)
  );

  // Work on a copy; preserve original order of ALL sections.
  const result = [...sections];

  // 0. One observations section per data section. The model sometimes writes them twice, in two wordings (live: every
  //    A-observation of Dunottar School appeared twice, 17 sections instead of 12). The first draft is kept: it follows
  //    the prompt's bold-label bullet format. Only an exact "A<n>. Observations" heading counts as a repeat.
  const seenObs = new Set();
  for (let i = 0; i < result.length; i++) {
    const m = /^(A\d+)\.\s*(?:(KS[245])\s+)?Observations?$/i.exec((result[i].heading ?? '').trim());
    if (!m) continue;
    const key = `${m[1]}${m[2] ? ' ' + m[2] : ''}`.toUpperCase();          // A3 KS2, A3 KS4 ... are different observations
    if (seenObs.has(key)) { result.splice(i, 1); i--; dupesDropped++; } else seenObs.add(key);
  }
  if (dupesDropped) log('observations_deduped', { dropped: dupesDropped });

  // 1. Strip orphan observations (A-prefix observations with no matching data section)
  for (let i = result.length - 1; i >= 0; i--) {
    const h = result[i].heading ?? '';
    const isObs = /^A\d+\./i.test(h) && /\bObservations?\b/i.test(h);
    if (!isObs) continue;
    const prefix = h.match(/^(A\d+)/)?.[1];
    if (!prefix || !dataPrefixes.has(prefix)) {
      result.splice(i, 1);
    }
  }

  // 2. Insert placeholders for data sections A2–A7 that lack an observation
  for (const prefix of [...dataPrefixes].sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1)))) {
    if (prefix === 'A1') continue;
    const hasObs = result.some(s =>
      /^A\d+\./i.test(s.heading ?? '') &&
      /\bObservations?\b/i.test(s.heading ?? '') &&
      s.heading?.startsWith(prefix + '.')
    );
    if (hasObs) continue;

    // Find the last section with this prefix (should be the data section) and insert after it
    let insertIdx = -1;
    for (let i = 0; i < result.length; i++) {
      if ((result[i].heading ?? '').startsWith(prefix + '.')) insertIdx = i + 1;
    }
    if (insertIdx < 0) insertIdx = result.length;
    result.splice(insertIdx, 0, {
      heading: `${prefix}. Observations`,
      body: '_Analysis not available for this section._',
      flag: 'none',
    });
  }

  return result;
}

// ── In-memory job store for async Call 2 ────────────────────────────────────

const ASYNC_TTL_MS = 120_000;  // drop jobs older than 2 minutes
const call2Jobs = new Map();

// Periodic cleanup of stale jobs (every 60s)
setInterval(() => {
  const cutoff = Date.now() - ASYNC_TTL_MS;
  for (const [id, job] of call2Jobs) {
    if (job.created < cutoff) call2Jobs.delete(id);
  }
}, 60_000).unref();

// ── Retry helper (exponential backoff with jitter) ──────────────────────────

async function fetchWithRetry(url, options, maxRetries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, options);
      if (res.ok) return res;
      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`HTTP ${res.status}`);
        if (attempt < maxRetries) {
          const delay = Math.floor(Math.pow(2, attempt) * 1000 + Math.random() * 500);
          log('retry_backoff', { attempt: attempt + 1, status: res.status, delayMs: delay });
          await new Promise(r => setTimeout(r, delay));
          continue;
        }
      }
      return res;
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries && (err.name === 'TimeoutError' || err.message?.includes('timed out') || err.message?.includes('fetch failed'))) {
        const delay = Math.floor(Math.pow(2, attempt) * 1000 + Math.random() * 500);
        log('retry_backoff', { attempt: attempt + 1, error: err.message, delayMs: delay });
        await new Promise(r => setTimeout(r, delay));
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

// Partially applied — returns { res, ms } or throws { httpError }
async function callOpenAI(url, payload, timeoutMs) {
  const t0 = Date.now();
  const auth = payload._auth;
  delete payload._auth;  // OpenAI rejects unknown parameters
  try {
    const res = await fetchWithRetry(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': auth },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { res, ms: Date.now() - t0 };
  } catch (err) {
    const timedOut = err.name === 'TimeoutError' || err.message?.includes('timed out');
    throw {
      httpError: {
        status: timedOut ? 504 : 502,
        summary: timedOut ? 'The research provider timed out.' : 'The research provider could not complete the request.',
      },
      ms: Date.now() - t0,
    };
  }
}

/**
 * Deterministic flag overrides on the sections of a Branch 1 answer. partAFlags keys look like 'A5. Academic Performance'; the sections that
 * carry them are those data sections AND the model's verdicts ('A5. Observations'), matched on the numeric prefix ("A5").
 */
function applyPartAFlags(sections, partAFlags) {
  if (!Object.keys(partAFlags ?? {}).length) return;
  for (const s of sections) {
    const prefix = s.heading?.match(/^(A\d+)\./)?.[1];
    if (!prefix) continue;
    for (const [flagKey, flagVal] of Object.entries(partAFlags)) {
      if (flagKey.startsWith(prefix + '.') && flagVal !== undefined) { s.flag = flagVal; break; }
    }
  }
}

// Resumes a stored Call 2 job — runs the heavy (web search) call for either branch.
async function processCall2(job, event, body, t0) {
  const { call2Data, apiConfig } = job;
  const { govukBlock, question } = call2Data;
  const { model, baseUrl, apiKey, promptFile, isAdmin } = apiConfig;

  if (call2Data.branch === 'prompt_branch_1') {
    // ── Branch 1: Call 2 (Part B + Part C) ────────────────────────────────
    const { govukSchool, partAFlags, partASections, qt1Title, qt1Summary, qt1Scorecard, qt1Verdict } = call2Data;

    const call2Instructions = applyPromptFeatures(getBCInstructions(promptFile), call2Data.features) + (govukBlock ? `\n\n${govukBlock}` : '');     // text for a feature that is off is not sent
    const call2IsReasoning = /^o\d/i.test(model);
    const call2Payload = {
      _auth:  `Bearer ${apiKey}`,
      model,
      tools: [{ type: 'web_search', user_location: { type: 'approximate', country: 'GB', city: 'London', region: 'London', timezone: 'Europe/London' }, external_web_access: true }],
      tool_choice: 'auto',
      include: ['web_search_call.action.sources'],
      instructions: call2Instructions,
      input: question,
      max_output_tokens: parseInt(process.env.OPENAI_MAX_TOKENS ?? '8000', 10),
      text: { format: SCHEMA_BC },
    };
    if (call2IsReasoning) call2Payload.reasoning = { effort: process.env.OPENAI_REASONING_EFFORT ?? 'low' };

    let call2Response, call2Ms;
    try {
      const { res, ms } = await callOpenAI(`${baseUrl}/responses`, call2Payload, 120000);
      call2Ms = ms;
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        log('call2_error', { branch: 'prompt_branch_1', status: res.status, body: body.slice(0, 500) });
        throw { httpError: { status: res.status, summary: 'Call 2 failed: HTTP ' + res.status + ' — ' + body.slice(0, 200) } };
      }
      call2Response = await res.json();
    } catch (err) {
      const httpErr = err.httpError;
      if (httpErr) {
        job.status = 'error';
        job.error = httpErr.summary;
        log('research_request', { status: httpErr.status === 504 ? 'timeout' : 'upstream_error', httpStatus: httpErr.status, branch: 'prompt_branch_1', model, question: question.slice(0, 200), ms: Date.now() - t0 });
        return errorResponse(httpErr.status, { error: httpErr.summary });
      }
      throw err;
    }

    const call2Parsed = parseOpenAIResponse(call2Response);
    const bcSections = call2Parsed.sections ?? [];
    const call2Searches = (call2Response.output ?? []).filter(i => i.type === 'web_search_call').map(i => i.action?.query ?? null).filter(Boolean);
    const deferredPartA = partASections.filter(s => s._deferred);
    const visiblePartA = partASections.filter(s => !s._deferred);
    let finalSections = tidySections(normaliseC1Table(tagPartLabels(
      enforceObservations(
        interleaveVerdicts([...visiblePartA, ...deferredPartA], bcSections),
        partASections
      )
    )));
    finalSections = withOfficialSources(finalSections, [govukSchool]);      // the government sources behind the tables, listed by the server

    applyPartAFlags(finalSections, partAFlags);

    const ms = Date.now() - t0;
    const usage = call2Response?.usage ?? {};
    log('research_request', { status: 'completed', httpStatus: 200, branch: 'prompt_branch_1', model, question: question.slice(0, 200), ms, govuk: { ms: 0, injected: true, chars: govukBlock.length }, call2: { ms: call2Ms, outputTokens: usage.output_tokens ?? null, searches: call2Searches.length }, output: { title: qt1Title, partASections: partASections.length, bcSections: finalSections.length } });

    const result = { status: 'completed', httpStatus: 200, title: qt1Title, summary: qt1Summary, scorecard: qt1Scorecard, verdict: qt1Verdict, sections: finalSections };
    job.status = 'completed';
    job.result = result;
    return okResponse(isAdmin ? { ...result, _trace: { totalMs: ms, call2: { ms: call2Ms, model, inputTokens: usage.input_tokens ?? null, outputTokens: usage.output_tokens ?? null, webSearches: call2Searches.length }, output: { title: qt1Title, sections: finalSections.length } } } : result);
  }

  // ── Branch 2: Call 2 (Full Comparison) ──────────────────────────────────
  const { qt2Title, qt2Summary, qt2Scorecard, qt2Verdict } = call2Data;

  const call2Instructions = getBranchInstructions('prompt_branch_2', promptFile) + (govukBlock ? `\n\n${govukBlock}` : '');
  const call2IsReasoning = /^o\d/i.test(model);
  const call2Payload = {
    _auth: `Bearer ${apiKey}`,
    model,
    tools: [{ type: 'web_search', user_location: { type: 'approximate', country: 'GB', city: 'London', region: 'London', timezone: 'Europe/London' }, external_web_access: true }],
    tool_choice: 'auto',
    include: ['web_search_call.action.sources'],
    instructions: call2Instructions,
    input: question,
    max_output_tokens: parseInt(process.env.OPENAI_MAX_TOKENS ?? '8000', 10),
    text: { format: SCHEMA_BC },
  };
  if (call2IsReasoning) call2Payload.reasoning = { effort: process.env.OPENAI_REASONING_EFFORT ?? 'low' };

  let call2Response, call2Ms;
  try {
    const { res, ms } = await callOpenAI(`${baseUrl}/responses`, call2Payload, 120000);
    call2Ms = ms;
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      log('call2_error', { branch: 'prompt_branch_2', status: res.status, body: body.slice(0, 500) });
      throw { httpError: { status: res.status, summary: 'Call 2 failed: HTTP ' + res.status + ' — ' + body.slice(0, 200) } };
    }
    call2Response = await res.json();
  } catch (err) {
    const httpErr = err.httpError;
    if (httpErr) {
      job.status = 'error';
      job.error = httpErr.summary;
      log('research_request', { status: httpErr.status === 504 ? 'timeout' : 'upstream_error', httpStatus: httpErr.status, branch: 'prompt_branch_2', model, question: question.slice(0, 200), ms: Date.now() - t0 });
      return errorResponse(httpErr.status, { error: httpErr.summary });
    }
    throw err;
  }

  const call2Parsed = parseOpenAIResponse(call2Response);
  const schools = call2Data.schools ?? [];
  let aiSections = call2Parsed.sections ?? [];

  // Strip any AI-generated Part A sections that aren't Observations.
  // Server-rendered tables provide the data — the AI must not output
  // duplicate A1/A2/etc sections with empty tables.
  aiSections = aiSections.filter(s => {
    if (/^A\d+\./i.test(s.heading ?? '')) {
      // Keep only Observation sections, strip any tables from them
      if (!/\bObservations?\b/i.test(s.heading ?? '')) return false;
      s.body = (s.body || '').split('\n').filter(l => !l.trim().startsWith('|') && !/^\|?\s*[-:| ]+\s*\|?$/.test(l.trim())).join('\n').trim();
    }
    return true;
  });

  // Server-render Part A tables and interleave with AI observations
  const partATables = schools.length >= 1 ? renderPartAComparison(schools) : [];
  const interleaved = interleaveVerdicts(partATables, aiSections);
  const finalSections = withOfficialSources(tagPartLabels(normaliseComparisonTable(interleaved, schoolNames.length >= 2 ? schoolNames : qt2Title.split(/\s+vs\.?\s+/i))), schools);

  const call2Searches = (call2Response.output ?? []).filter(i => i.type === 'web_search_call').map(i => i.action?.query ?? null).filter(Boolean);
  const ms = Date.now() - t0;
  const usage = call2Response?.usage ?? {};

  log('research_request', { status: 'completed', httpStatus: 200, branch: 'prompt_branch_2', model, question: question.slice(0, 200), ms, govuk: { ms: 0, injected: true, chars: govukBlock.length }, call2: { ms: call2Ms, outputTokens: usage.output_tokens ?? null, searches: call2Searches.length }, output: { title: qt2Title, sections: finalSections.length } });

  const result = { status: 'completed', httpStatus: 200, title: qt2Title, summary: qt2Summary, scorecard: qt2Scorecard, verdict: qt2Verdict, sections: finalSections };
  job.status = 'completed';
  job.result = result;
  return okResponse(isAdmin ? { ...result, _trace: { totalMs: ms, call2: { ms: call2Ms, model, inputTokens: usage.input_tokens ?? null, outputTokens: usage.output_tokens ?? null, webSearches: call2Searches.length }, output: { title: qt2Title, sections: finalSections.length } } } : result);
}

// What the daily limit made of THIS request, for the X-Answers-Used header ("3/10" = this visitor's count today; "unavailable" = the counter failed and the
// request went through). A Lambda container handles one request at a time, so a module variable is safe. It lets the owner check from outside
// that the counter really counts, since a counter that fails open would otherwise look exactly like one that works.
let rateNote = null;
export const handler = async (event) => {
  requestIp = null;                         // set again below once the features are known
  requestSmoke = false;                     // set again below, and only for an admin-keyed request
  requestSource = {};                       // set again below, once the features are known
  requestInternal = false;
  requestTier = null;
  requestCorrections = [];
  rateNote = null;
  const res = await handleRequest(event);
  if (rateNote && res && typeof res === 'object') res.headers = { ...(res.headers ?? {}), 'X-Answers-Used': rateNote };
  return res;
};

async function handleRequest(event) {
  const t0 = Date.now();

  // ── GET: job status polling ────────────────────────────────────────────────
  const method = event.requestContext?.http?.method ?? 'POST';
  // ── GET /api/features: what is switched on, for the page (features.js) ──────────────────────────────────────
  if (method === 'GET' && (event.requestContext?.http?.path ?? '') === '/api/features') {
    const { flags, warnings } = resolveFeatures();
    if (warnings.length) log('features_warning', { warnings });
    return { statusCode: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify({ httpStatus: 200, features: publicFeatures(flags) }) };
  }
  if (method === 'GET') {
    const params = event.queryStringParameters ?? {};
    const jobId = params.jobId;
    if (!jobId) return errorResponse(400, { error: 'Missing jobId query parameter.' });

    const job = call2Jobs.get(jobId);
    if (!job) return errorResponse(404, { error: 'Job not found or expired.' });

    if (job.status === 'completed') {
      call2Jobs.delete(jobId);
      return okResponse(job.result);
    }
    if (job.status === 'error') {
      call2Jobs.delete(jobId);
      return errorResponse(502, { error: job.error || 'Call 2 failed.' });
    }
    return okResponse({ status: 'processing', _jobId: jobId });
  }

  // ── POST: analytics / feedback (fire-and-forget) ──────────────────────────────
  const path = event.requestContext?.http?.path ?? '/';
  if (method === 'POST' && (path === '/api/feedback' || path === '/api/analytics/click')) {
    let fbBody;
    try { fbBody = JSON.parse(event.body ?? '{}'); } catch { fbBody = {}; }
    // Analytics, the feedback form and the section thumbs are separate features: an event whose feature is off is dropped, not logged
    const eventFeature = featureForEvent(fbBody.event);
    const feedbackFlags = resolveFeatures().flags;
    requestIp = addressFor(event, feedbackFlags);
    requestInternal = internalCaller(event, fbBody.src);
    if (!isOn(feedbackFlags, eventFeature)) return okResponse({ status: 'ignored', httpStatus: 200 });
    const fb = {
      name: (fbBody.event || 'feedback').slice(0, 64),
      branch: (fbBody.branch || '').slice(0, 32),
      section: (fbBody.section || '').slice(0, 128),
      rating: (fbBody.rating || '').slice(0, 8),
      text: (fbBody.text || '').slice(0, 500),
      email: (fbBody.email || '').slice(0, 120)
    };
    const version = appVersion();
    log('feedback', { ...fb, ...(isOn(feedbackFlags, 'platform.analytics') ? cleanSource(fbBody.src) : {}), version });      // the source tags go on events too (never on the Trello card: ticketFor gets fb only)
    // A Trello card for written feedback (platform.feedback_tickets). The log line above is the record; the card is a convenience and never changes the answer
    if (isOn(feedbackFlags, 'platform.feedback_tickets')) {
      const cfg = trelloConfig();
      const ticket = ticketFor(fb, new Date(), version);
      if (ticket && !cfg) log('feedback_ticket', { ok: false, reason: 'not_configured' });
      else if (ticket) { const r = await createFeedbackCard(ticket, { config: cfg }); log('feedback_ticket', { ok: r.ok, status: r.status ?? null, reason: r.reason ?? null, labelled: r.labelled ?? false }); }
    }
    return okResponse({ status: 'logged', httpStatus: 200 });
  }

  // ── POST: research request ──────────────────────────────────────────────────

  // Parse body
  let body;
  try {
    body = JSON.parse(event.body ?? '{}');
  } catch {
    log('research_request', { status: 'invalid_json', httpStatus: 400 });
    return errorResponse(400, { error: 'Invalid JSON payload.' });
  }

  // ── Resume: skip Call 1, run Call 2 directly from stored data ──────────────
  if (body._resume) {
    const job = call2Jobs.get(body._resume);
    if (!job || job.status === 'completed' || job.status === 'error') {
      return errorResponse(404, { error: 'Job not found, already completed, or expired.' });
    }
    return await processCall2(job, event, body, t0);
  }

  // Validate
  const errors = validatePayload(body);
  if (errors.length) {
    log('research_request', { status: 'validation_failed', httpStatus: 400, branch: body.branch ?? null });
    return errorResponse(400, { error: 'Validation failed.', details: errors });
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    log('research_request', { status: 'misconfigured', httpStatus: 503, branch: body.branch });
    return errorResponse(503, { error: 'OPENAI_API_KEY is not configured.' });
  }

  // Admin overrides — only honoured when _adminKey matches ADMIN_KEY env var
  const adminKey = process.env.ADMIN_KEY;
  const isAdmin  = adminKey && body._adminKey === adminKey;
  requestSmoke = Boolean(isAdmin && body._smoke === true);
  const model     = (isAdmin && body._model)      ? body._model      : (process.env.OPENAI_MODEL ?? 'gpt-5.4-mini');
  const promptFile= (isAdmin && body._promptFile) ? body._promptFile : null;

  // ── Feature flags (features.js): a switched-off branch is refused before any lookup or model call ───────────────────
  const featureState = resolveFeatures({ requestSetting: isAdmin ? body._features : null });
  if (featureState.warnings.length) log('features_warning', { warnings: featureState.warnings });
  const features = featureState.flags;
  requestIp = addressFor(event, features);
  requestInternal = internalCaller(event, body.src);
  requestSource = isOn(features, 'platform.analytics') ? cleanSource(body.src) : {};       // where the visit came from: analytics, so off = not logged
  const branchFeature = BRANCH_FEATURES[body.branch];
  if (branchFeature && !isOn(features, branchFeature)) {
    log('research_request', { status: 'feature_off', httpStatus: 404, branch: body.branch, feature: branchFeature });
    return errorResponse(404, { error: 'This question path is not available right now.', feature: branchFeature });
  }

  // ── The paywall (paywall.js): a free answer first, the full research only on a valid unlock ─────────────────────────
  // Decided before the daily limit and before any lookup, so a refused unlock costs nothing.
  const wall = paywallTier({ paywallOn: isOn(features, 'platform.paywall'), isAdmin, branch: body.branch, token: body._unlock, question: body.question, testUnlockOn: isOn(features, 'platform.paywall_test_unlock') });
  if (wall.tier === 'refused') {
    log('research_request', { status: wall.status, httpStatus: wall.httpStatus, branch: body.branch, reason: wall.reason ?? null });
    return errorResponse(wall.httpStatus, { status: wall.status, httpStatus: wall.httpStatus, error: wall.error });
  }
  const tier = wall.tier;                                  // 'full' | 'free' | 'unlock'
  requestTier = tier === 'full' ? null : tier;
  const testUnlockOn = isOn(features, 'platform.paywall_test_unlock');
  const fakeDoorOn = isOn(features, 'platform.paywall_fake_door');
  const lockData = !isOn(features, 'platform.paywall_free_area_figures');      // the figures are held back unless the owner keeps them free

  // ── Wales (wales.js, platform.wales_notice): every source here is English, so say so plainly. Before the daily limit and before any
  // lookup or model call: the answer costs nothing and must not use up the visitor's allowance. ─────────────────────────────────
  const walesOn = isOn(features, 'platform.wales_notice');
  const walesNotice = (via) => {
    log('research_request', { status: 'not_covered', reason: 'wales', via, httpStatus: 200, branch: body.branch });
    return okResponse({ httpStatus: 200, ...WALES_RESULT, sections: WALES_RESULT.sections.map(x => ({ ...x })) });
  };
  if (walesOn && !(isAdmin && body._debugGovuk)) {
    const hit = await walesInQuestion(body.question, safeFetchJson);
    if (hit) return walesNotice(hit.via);
  }

  // ── Daily limit on answers (rate-limit.js): counted before any lookup or model call, so a refused request costs nothing ────────────
  // Not applied to the admin key. Any failure of the counter lets the request through (we never block a visitor for our own fault).
  if (!isAdmin && isOn(features, 'platform.rate_limit')) {
    const limitCfg = rateLimitConfig();
    if (limitCfg) {
      const verdict = await checkLimits({ ip: event.requestContext?.http?.sourceIp ?? null, config: limitCfg });
      if (verdict.error) log('rate_limit_error', { error: verdict.error });
      rateNote = verdict.error ? 'unavailable' : (verdict.used != null ? `${verdict.used}/${limitCfg.perVisitor}` : null);
      if (!verdict.allowed) {
        log('research_request', { status: 'rate_limited', httpStatus: 429, branch: body.branch, scope: verdict.scope, limit: verdict.limit });
        const message = limitMessage(verdict.scope, verdict.limit);
        return errorResponse(429, { status: 'rate_limited', httpStatus: 429, scope: verdict.scope, limit: verdict.limit, message, title: 'Daily limit reached', summary: message });
      }
    }
  }

  const baseUrl = (process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '');

  // ── Debug mode: return raw govuk block without AI call (admin only) ──────────
  if (isAdmin && body._debugGovuk) {
    try {
      const govukResult = await fetchGovDataForPrompt(
        body.question,
        body.branch ?? 'prompt_branch_1',
        apiKey,
        baseUrl,
        model,
      );
      const block  = govukResult?.block  ?? '';
      const flags  = govukResult?.flags  ?? {};
      const school = govukResult?.schools?.[0] ?? null;
      const partA  = school ? renderPartA(school, computeFlags(school)) : [];
      return okResponse({ status: 'debug_govuk', block, flags, partASectionCount: partA.length });
    } catch (err) {
      return okResponse({ status: 'debug_govuk_error', error: err.message });
    }
  }

  // ── Branch 1: two-call architecture ─────────────────────────────────────────
  //   Step 1 — Fetch gov.uk data (always)
  //   Step 2 — Call 1: Quick Take + scorecard (cheap, no web search)
  //   Step 3 — Server-render Part A (deterministic)
  //   Step 4 — Call 2: Part B + Part C (full model, web search)
  //   Step 5 — Assemble and return
  //
  // Branches 2, 3, 4 continue to use the original single-call flow below.

  if (body.branch === 'prompt_branch_1') {
    // ── Step 1: Fetch gov.uk data ─────────────────────────────────────────────
    let govukBlock = '';
    let govukFlags = {};
    let govukSchool = null;
    let govukMs = 0;
    let qt1Block = '';
    let govukSchools = null;      // null = the fetch itself threw (carry on as before); an array = it ran
    try {
      const govukT0 = Date.now();
      const govukResult = await lookupSchools({ body, branch: 'prompt_branch_1', features, apiKey, baseUrl, model });
      govukSchools = govukResult?.schools ?? [];
      govukBlock  = govukResult?.block  ?? '';
      govukFlags  = govukResult?.flags  ?? {};
      govukSchool = govukResult?.schools?.[0] ?? null;
      qt1Block    = govukResult?.quickTakeBlock ?? '';
      govukMs = Date.now() - govukT0;
    } catch (err) {
      log('govuk_inject_error', { branch: 'prompt_branch_1', error: err.message });
      // Non-fatal — continue with empty data; server-rendered Part A will show "not retrieved"
    }

    // A school the register found that sits at a Welsh postcode: every figure here is English, so say so instead of a thin report.
    if (walesOn && govukSchools?.length && await anyWelshSchool(govukSchools, safeFetchJson)) return walesNotice('school');

    // A school was asked for and none matched: say so. Never ask the model to write about a school we could not identify.
    // (Nothing asked for at all, an empty list, keeps the old behaviour.)
    if (govukSchools?.length && !govukSchools.some(x => x.identity?.urn)) {
      log('research_request', { status: 'school_not_found', httpStatus: 200, branch: body.branch, model, question: body.question.slice(0, 200), ms: Date.now() - t0 });
      return okResponse(schoolNotFoundResult(govukSchools));
    }

    // ── Step 2: Call 1 — Quick Take + scorecard ───────────────────────────────
    // Use a condensed ~500-token block for Call 1 (headline metrics only).
    // The full slim block goes to Call 2 which needs Ofsted narratives, subject
    // tables, financial detail, and census breakdowns.
    const verdictOn = isOn(features, 'platform.verdict_block');
    const qt1Instructions = applyPromptFeatures(QUICK_TAKE_INSTRUCTIONS, features) + (qt1Block ? `\n\n${qt1Block}` : '');
    const qt1Model  = process.env.OPENAI_QUICK_TAKE_MODEL ?? model;
    const qt1IsReasoning = /^o\d/i.test(qt1Model);

    let qt1Response = null;
    let qt1Ms = 0;
    let qt1HttpError = null; // { status, summary } — set on non-2xx or network/timeout

    const qt1T0 = Date.now();
    try {
      const qt1Payload = {
        model:             qt1Model,
        tool_choice:       'none',   // no web search for Quick Take
        instructions:      qt1Instructions,
        input:             body.question,
        max_output_tokens: 2000,
        text:              { format: quickTakeSchema(verdictOn) },
      };
      if (qt1IsReasoning) qt1Payload.reasoning = { effort: 'low' };

      const qt1Res = await fetch(`${baseUrl}/responses`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        body:    JSON.stringify(qt1Payload),
        signal:  AbortSignal.timeout(40000),
      });
      qt1Ms = Date.now() - qt1T0;
      if (qt1Res.ok) {
        qt1Response = await qt1Res.json();
      } else {
        const txt = await qt1Res.text().catch(() => '');
        const summary =
          qt1Res.status === 401 || qt1Res.status === 403 ? 'The research provider rejected the API key. Check OPENAI_API_KEY.' :
          qt1Res.status === 429 ? 'The research provider is rate-limiting requests. Try again shortly.' :
          'The research provider could not complete the request.';
        qt1HttpError = { status: qt1Res.status, summary };
        log('qt1_error', { status: qt1Res.status, body: txt.slice(0, 200) });
      }
    } catch (err) {
      qt1Ms = Date.now() - qt1T0;
      const timedOut = err.name === 'TimeoutError' || err.message?.includes('timed out');
      qt1HttpError = {
        status:  timedOut ? 504 : 502,
        summary: timedOut ? 'The research provider timed out. Try again.' : 'The research provider could not complete the request.',
      };
      log('qt1_error', { error: err.message });
    }

    // Propagate Call 1 fatal errors immediately — same contract as the single-call path
    if (qt1HttpError) {
      log('research_request', { status: 'upstream_error', httpStatus: qt1HttpError.status, branch: body.branch, model, question: body.question.slice(0, 200), ms: Date.now() - t0 });
      return okResponse({ status: 'upstream_error', httpStatus: qt1HttpError.status, title: 'Research provider error', summary: qt1HttpError.summary, scorecard: [], sections: [{ heading: 'What happened', body: qt1HttpError.summary, flag: 'none' }] });
    }

    // Parse Call 1 — extract title, summary, scorecard; propagate format errors immediately
    const qt1Parsed = parseOpenAIResponse(qt1Response ?? {});
    if (qt1Parsed.status === 'upstream_invalid_format') {
      log('research_request', { status: 'upstream_invalid_format', httpStatus: qt1Parsed.httpStatus ?? 502, branch: body.branch, model, question: body.question.slice(0, 200), ms: Date.now() - t0 });
      return okResponse(qt1Parsed);
    }
    // The model writes the title; the local authority in its brackets is a fact from the register (a wrong one is put right)
    const qt1Title    = titleWithOwnAuthority(qt1Parsed.title || '', govukSchool?.identity?.la);
    const qt1Summary  = qt1Parsed.summary  || '';
    // The deprivation row comes from the data, not the model (it has read "decile 10" as the worst); a wrong direction in the prose is logged
    const imdDecile = govukSchool?.area?.imd?.imdDecile ?? null;
    const qt1Scorecard = correctDeprivationRow(qt1Parsed.scorecard || [], imdDecile);
    if (imdDirectionWrong(`${qt1Summary} ${JSON.stringify(qt1Parsed.scorecard ?? [])}`, imdDecile)) log('imd_direction_mismatch', { branch: body.branch, decile: imdDecile });
    const qt1Verdict = verdictOn ? (buildVerdict({ raw: qt1Parsed.verdict, scorecard: qt1Scorecard, question: body.question, branch: body.branch }) ?? undefined) : undefined;
    if (verdictOn && !qt1Verdict) log('verdict_missing', { branch: body.branch });
    if (verdictToneMismatch(qt1Verdict)) log('verdict_tone_mismatch', { branch: body.branch, tone: qt1Verdict.tone });

    // ── Step 3: Server-render Part A ──────────────────────────────────────────
    // Flags come from structured data — fully deterministic, no AI needed.
    const partAFlags = govukSchool ? computeFlags(govukSchool) : govukFlags;
    const partASections = govukSchool
      ? renderPartA(govukSchool, partAFlags)
      : [];  // No school data — Part A will be empty; Call 2 can note this

    // Oxbridge admissions for THIS school (oxbridge.js), as a sixth-form area of A3 and one line for the model. Matched by postcode and name; no match, no area.
    if (govukSchool && isOn(features, 'branch.1.oxbridge')) {
      const oxRec = findOxbridge(govukSchool.identity);
      if (addOxbridgeArea(partASections, oxRec)) { govukBlock += `\n\n${oxbridgeModelLine(oxRec)}`; log('oxbridge_shown', { urn: govukSchool.identity?.urn }); }
    }

    // Deferred sections (e.g. A9 Pupil Experience) are held back from partial
    // responses and only included in the full response when Call 2 succeeds.
    const deferredPartA = partASections.filter(s => s._deferred);
    const visiblePartA  = partASections.filter(s => !s._deferred);

    // ── The paywall's FREE answer (paywall.js): everything so far (lookups, the small summary call, Part A tables) and NOTHING from the big call ──
    if (tier === 'free') {
      const freeSections = withOfficialSources(tidySections(tagPartLabels(visiblePartA)), govukSchools ?? []);
      applyPartAFlags(freeSections, partAFlags);
      log('research_request', { status: 'completed', httpStatus: 200, branch: 'prompt_branch_1', model, question: body.question.slice(0, 200), ms: Date.now() - t0, govuk: { ms: govukMs, injected: govukBlock.length > 0, chars: govukBlock.length }, call1: { ms: qt1Ms, outputTokens: qt1Response?.usage?.output_tokens ?? null }, output: { title: qt1Title, partASections: visiblePartA.length } });
      return okResponse(freeAnswer({ branch: 'prompt_branch_1', question: body.question, header: { title: qt1Title, summary: qt1Summary, scorecard: qt1Scorecard, verdict: qt1Verdict }, sections: freeSections, testUnlockOn, fakeDoorOn, lockData }));
    }

    // ── Async split (opt-in via _async): return Call 1 immediately ──────────
    if (body._async && !body._resume) {
      const jobId = crypto.randomUUID();
      call2Jobs.set(jobId, {
        status: 'processing',
        created: Date.now(),
        call2Data: {
          branch: 'prompt_branch_1',
          govukBlock, govukSchool, partAFlags,
          partASections: partASections.map(s => ({ ...s })),
          qt1Title, qt1Summary, qt1Scorecard, qt1Verdict,
          question: body.question, features,
        },
        apiConfig: { model, baseUrl, apiKey, promptFile, isAdmin },
      });
      const partialSections = tagPartLabels(visiblePartA);
      const ms = Date.now() - t0;
      log('research_request', { status: 'partial', httpStatus: 200, branch: 'prompt_branch_1', model, question: body.question.slice(0, 200), ms, govuk: { ms: govukMs, injected: govukBlock.length > 0, chars: govukBlock.length }, call1: { ms: qt1Ms, outputTokens: qt1Response?.usage?.output_tokens ?? null }, output: { title: qt1Title, partASections: visiblePartA.length } });
      return okResponse({ status: 'partial', httpStatus: 200, _jobId: jobId, title: qt1Title, summary: qt1Summary, scorecard: qt1Scorecard, verdict: qt1Verdict, sections: partialSections });
    }

    // ── Step 4: Call 2 — Part B + Part C ─────────────────────────────────────
    const call2Instructions = applyPromptFeatures(getBCInstructions(promptFile), features) + (govukBlock ? `\n\n${govukBlock}` : '');
    const call2IsReasoning  = /^o\d/i.test(model);

    let call2Response = null;
    let call2Ms = 0;
    let call2Err = null;
    try {
      const call2T0 = Date.now();
      const call2Payload = {
        model,
        tools: [{
          type: 'web_search',
          user_location: { type: 'approximate', country: 'GB', city: 'London', region: 'London', timezone: 'Europe/London' },
          external_web_access: true,
        }],
        tool_choice: 'auto',
        include:     ['web_search_call.action.sources'],
        instructions: call2Instructions,
        input:        body.question,
        max_output_tokens: parseInt(process.env.OPENAI_MAX_TOKENS ?? '8000', 10),
        text: { format: SCHEMA_BC },
      };
      if (call2IsReasoning) call2Payload.reasoning = { effort: process.env.OPENAI_REASONING_EFFORT ?? 'low' };

      const sendCall2 = (note) => fetch(`${baseUrl}/responses`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        body:    JSON.stringify(note ? { ...call2Payload, input: `${body.question}\n\n${note}` } : call2Payload),
        signal:  AbortSignal.timeout(110000),
      });
      const call2Res = await sendCall2();

      if (!call2Res.ok) {
        const txt = await call2Res.text().catch(() => '');
        call2Err = { status: call2Res.status, body: txt.slice(0, 400) };
        const errSummary =
          call2Res.status === 401 || call2Res.status === 403 ? 'The research provider rejected the API key.' :
          call2Res.status === 429 ? 'Rate limit reached — try again shortly.' :
          'The research provider could not complete the request.';
        log('research_request', { status: 'upstream_error', httpStatus: call2Res.status, branch: body.branch, model, ms: Date.now() - t0 });
        // Return partial result: Quick Take + visible Part A only (no deferred sections)
        const partialSections = tagPartLabels(visiblePartA);
        return okResponse({
          status: 'partial',
          httpStatus: 200,
          title:    qt1Title,
          summary:  qt1Summary,
          scorecard: qt1Scorecard, verdict: qt1Verdict,
          sections: partialSections,
          _warning: `Part B and Part C could not be generated: ${errSummary}`,
        });
      }

      call2Response = await call2Res.json();
      call2Ms = Date.now() - call2T0;
      // Research sections missing (all of them, or one the branch must return): ask once more if there is time; keeps the better reply
      call2Response = await retryMissingResearch({ response: call2Response, branch: body.branch, t0, send: sendCall2 });
      call2Ms = Date.now() - call2T0;
    } catch (err) {
      const timedOut = err.name === 'TimeoutError' || err.message?.includes('timed out');
      log('research_request', { status: timedOut ? 'timeout' : 'upstream_error', branch: body.branch, model, ms: Date.now() - t0 });
      const partialSections = tagPartLabels(visiblePartA);
      return okResponse({
        status: 'partial',
        httpStatus: 200,
        title:    qt1Title,
        summary:  qt1Summary,
        scorecard: qt1Scorecard, verdict: qt1Verdict,
        sections: partialSections,
        _warning: timedOut ? 'Part B and Part C timed out.' : 'Part B and Part C could not be generated.',
      });
    }

    // Parse Call 2 — sections only
    const call2Parsed = parseOpenAIResponse(call2Response);
    const bcSections  = call2Parsed.sections ?? [];
    if (!hasResearchParts(bcSections)) {
      // Still no Part B / Part C after the retry: say so, never present Part A alone as a complete report
      log('call2_missing_parts', { branch: body.branch, attempt: 2, headings: bcSections.map(s => String(s?.heading ?? '').slice(0, 40)) });
      log('research_request', { status: 'partial', httpStatus: 200, branch: body.branch, model, ms: Date.now() - t0 });
      return okResponse({
        status: 'partial', httpStatus: 200,
        title: qt1Title, summary: qt1Summary, scorecard: qt1Scorecard, verdict: qt1Verdict,
        sections: tagPartLabels(visiblePartA),
        _warning: 'Part B and Part C came back incomplete. Try the question again.',
      });
    }

    const stillMissing1 = missingResearchParts(bcSections, body.branch);     // some, not all: the answer is kept and says so
    if (stillMissing1.length) log('call2_missing_parts', { branch: body.branch, attempt: 2, missing: stillMissing1 });

    // Collect web search sources from Call 2
    const call2Searches = (call2Response?.output ?? [])
      .filter(item => item.type === 'web_search_call')
      .map(item => item.action?.query ?? null)
      .filter(Boolean);

    const call2Sources = [];
    for (const item of (call2Response?.output ?? [])) {
      if (item.type === 'web_search_call' && item.action?.sources) {
        for (const s of item.action.sources) {
          if (s.url) call2Sources.push({ heading: s.title || s.url, body: s.url });
        }
      }
    }

    // Rename model's "Sources" section → "Primary Sources", append Secondary Sources
    let primarySourcesBody = null;
    for (const s of bcSections) {
      if (/^sources?$/i.test(s.heading)) { s.heading = 'Primary Sources'; primarySourcesBody = s.body; break; }
    }
    if (call2Sources.length) {
      // Dedup: exclude any URL already present in ANY existing section body
      const allBodies = bcSections.map(s => s.body).filter(Boolean).join(' ');
      const secondary = call2Sources
        .filter(s => !allBodies.includes(s.body))
        .map(s => `[${s.heading}](${s.body})`);
      if (secondary.length) bcSections.push({ heading: 'Secondary Sources', body: secondary.join('\n'), flag: 'none' });
    }

    // ── Step 5: Assemble and return ───────────────────────────────────────────
    // Part A sections already have _partLabel on A1; tag B1 and C1 from Call 2.
    let finalSections = tidySections(normaliseC1Table(tagPartLabels(
      enforceObservations(
        interleaveVerdicts(partASections, bcSections),
        partASections
      )
    )));
    finalSections = withOfficialSources(finalSections, govukSchools ?? []);      // the government sources behind the tables, listed by the server

    applyPartAFlags(finalSections, partAFlags);      // deterministic flag overrides on the model's verdict sections

    const ms = Date.now() - t0;
    const call2Usage = call2Response?.usage ?? {};

    const trace = {
      totalMs: ms,
      govuk: {
        ms:              govukMs,
        injected:        govukBlock.length > 0,
        chars:           govukBlock.length,
        estimatedTokens: Math.ceil(govukBlock.length / 4),
      },
      call1: { ms: qt1Ms, model: qt1Model, inputTokens: qt1Response?.usage?.input_tokens ?? null, outputTokens: qt1Response?.usage?.output_tokens ?? null },
      call2: { ms: call2Ms, model, inputTokens: call2Usage.input_tokens ?? null, outputTokens: call2Usage.output_tokens ?? null, webSearches: call2Searches },
      output: { title: qt1Title, partASections: partASections.length, bcSections: bcSections.length },
    };

    log('research_request', {
      status: 'completed',
      httpStatus: 200,
      branch: body.branch,
      model,
      question: body.question.slice(0, 200),
      ms,
      govuk:  { ms: govukMs, injected: govukBlock.length > 0, chars: govukBlock.length },
      call1:  { ms: qt1Ms, outputTokens: trace.call1.outputTokens },
      call2:  { ms: call2Ms, outputTokens: trace.call2.outputTokens, searches: call2Searches.length },
      output: trace.output,
    });

    const result1 = {
      status:    'completed',
      httpStatus: 200,
      title:     qt1Title,
      summary:   qt1Summary,
      scorecard: qt1Scorecard, verdict: qt1Verdict,
      sections:  finalSections,
      ...(stillMissing1.length ? { _warning: `Some sections are missing from this answer: ${stillMissing1.join(', ')}. Ask again if you need them.` } : {}),
    };

    return okResponse(isAdmin ? { ...result1, _trace: trace } : result1);
  }

  // ── Branch 2: two-call flow (Quick Take + full comparison) ──────────────────

  if (body.branch === 'prompt_branch_2') {
    // ── Step 1: Fetch gov.uk data for all schools ──────────────────────────
    let govukBlock = '';
    let qt2Block = '';
    let govukMs = 0;
    let govukResult;
    try {
      const govukT0 = Date.now();
      govukResult = await lookupSchools({ body, branch: 'prompt_branch_2', features, apiKey, baseUrl, model });
      govukBlock = govukResult?.block ?? '';
      qt2Block   = govukResult?.quickTakeBlock ?? '';
      govukMs = Date.now() - govukT0;
    } catch (err) {
      log('govuk_inject_error', { branch: 'prompt_branch_2', error: err.message });
    }

    if (walesOn && govukResult?.schools?.length && await anyWelshSchool(govukResult.schools, safeFetchJson)) return walesNotice('school');

    // No school matched at all: say so (one of two matched keeps the comparison, with the other's column empty).
    if (govukResult?.schools?.length && !govukResult.schools.some(x => x.identity?.urn)) {
      log('research_request', { status: 'school_not_found', httpStatus: 200, branch: body.branch, model, question: body.question.slice(0, 200), ms: Date.now() - t0 });
      return okResponse(schoolNotFoundResult(govukResult.schools ?? []));
    }

    // ── Step 2: Call 1 — Quick Take Comparison ─────────────────────────────
    const verdictOn = isOn(features, 'platform.verdict_block');
    const qt2Instructions = applyPromptFeatures(QUICK_TAKE_COMPARISON_INSTRUCTIONS, features) + (qt2Block ? `\n\n${qt2Block}` : '');
    const qt2Model = process.env.OPENAI_QUICK_TAKE_MODEL ?? model;
    const qt2IsReasoning = /^o\d/i.test(qt2Model);

    let qt2Response = null;
    let qt2Ms = 0;
    let qt2HttpError = null;

    const qt2T0 = Date.now();
    try {
      const qt2Payload = {
        model:             qt2Model,
        tool_choice:       'none',
        instructions:      qt2Instructions,
        input:             body.question,
        max_output_tokens: 1200,
        text:              { format: quickTakeSchema(verdictOn) },
      };
      if (qt2IsReasoning) qt2Payload.reasoning = { effort: 'low' };

      const qt2Res = await fetch(`${baseUrl}/responses`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        body:    JSON.stringify(qt2Payload),
        signal:  AbortSignal.timeout(30000),
      });
      qt2Ms = Date.now() - qt2T0;
      if (qt2Res.ok) {
        qt2Response = await qt2Res.json();
      } else {
        const txt = await qt2Res.text().catch(() => '');
        const summary =
          qt2Res.status === 401 || qt2Res.status === 403 ? 'The research provider rejected the API key.' :
          qt2Res.status === 429 ? 'The research provider is rate-limiting requests. Try again shortly.' :
          'The research provider could not complete the request.';
        qt2HttpError = { status: qt2Res.status, summary };
        log('qt2_error', { status: qt2Res.status, body: txt.slice(0, 200) });
      }
    } catch (err) {
      qt2Ms = Date.now() - qt2T0;
      const timedOut = err.name === 'TimeoutError' || err.message?.includes('timed out');
      qt2HttpError = {
        status:  timedOut ? 504 : 502,
        summary: timedOut ? 'The research provider timed out.' : 'The research provider could not complete the request.',
      };
      log('qt2_error', { error: err.message });
    }

    if (qt2HttpError) {
      const qt2Status = qt2HttpError.status === 504 ? 'timeout' : 'upstream_error';
      log('research_request', { status: qt2Status, httpStatus: qt2HttpError.status, branch: 'prompt_branch_2', model, question: body.question.slice(0, 200), ms: Date.now() - t0 });
      return okResponse({ status: qt2Status, httpStatus: qt2HttpError.status, title: 'Research provider error', summary: qt2HttpError.summary, scorecard: [], sections: [{ heading: 'What happened', body: qt2HttpError.summary, flag: 'none' }] });
    }

    const qt2Parsed = parseOpenAIResponse(qt2Response ?? {});
    if (qt2Parsed.status === 'upstream_invalid_format') {
      log('research_request', { status: 'upstream_invalid_format', httpStatus: qt2Parsed.httpStatus ?? 502, branch: 'prompt_branch_2', model, question: body.question.slice(0, 200), ms: Date.now() - t0 });
      return okResponse(qt2Parsed);
    }
    const qt2Title    = qt2Parsed.title    || '';
    const qt2Summary  = qt2Parsed.summary  || '';
    const qt2Scorecard = qt2Parsed.scorecard || [];
    const qt2Verdict = verdictOn ? (buildVerdict({ raw: qt2Parsed.verdict, scorecard: qt2Scorecard, question: body.question, branch: 'prompt_branch_2' }) ?? undefined) : undefined;
    if (verdictOn && !qt2Verdict) log('verdict_missing', { branch: 'prompt_branch_2' });

    // ── The paywall's FREE answer (paywall.js): the comparison header and the official-record tables, NOTHING from the big call ──
    if (tier === 'free') {
      const freeSchools = govukResult?.schools ?? [];
      const freeSections = withOfficialSources(tagPartLabels(freeSchools.length >= 1 ? renderPartAComparison(freeSchools) : []), freeSchools);
      log('research_request', { status: 'completed', httpStatus: 200, branch: 'prompt_branch_2', model, question: body.question.slice(0, 200), ms: Date.now() - t0, govuk: { ms: govukMs, injected: govukBlock.length > 0, chars: govukBlock.length }, call1: { ms: qt2Ms, outputTokens: qt2Response?.usage?.output_tokens ?? null }, output: { title: qt2Title, partASections: freeSections.length } });
      return okResponse(freeAnswer({ branch: 'prompt_branch_2', question: body.question, header: { title: qt2Title, summary: qt2Summary, scorecard: qt2Scorecard, verdict: qt2Verdict }, sections: freeSections, testUnlockOn, fakeDoorOn, lockData }));
    }

    // ── Async split (opt-in via _async): return Call 1 immediately ──────────
    if (body._async && !body._resume) {
      const jobId = crypto.randomUUID();
      call2Jobs.set(jobId, {
        status: 'processing',
        created: Date.now(),
        call2Data: {
          branch: 'prompt_branch_2',
          govukBlock,
          schools: govukResult?.schools ?? [],
          schoolNames: (govukResult?.schools ?? []).map(s => s.identity?.officialName).filter(Boolean),
          qt2Title, qt2Summary, qt2Scorecard, qt2Verdict,
          question: body.question,
        },
        apiConfig: { model, baseUrl, apiKey, promptFile, isAdmin },
      });
      const ms = Date.now() - t0;
      log('research_request', { status: 'partial', httpStatus: 200, branch: 'prompt_branch_2', model, question: body.question.slice(0, 200), ms, govuk: { ms: govukMs, injected: govukBlock.length > 0, chars: govukBlock.length }, call1: { ms: qt2Ms, outputTokens: qt2Response?.usage?.output_tokens ?? null }, output: { title: qt2Title } });
      return okResponse({ status: 'partial', httpStatus: 200, _jobId: jobId, title: qt2Title, summary: qt2Summary, scorecard: qt2Scorecard, verdict: qt2Verdict, sections: [] });
    }

    // ── Step 3: Call 2 — Full Comparison with web search ──────────────────
    const call2Instructions = getBranchInstructions('prompt_branch_2', promptFile) + (govukBlock ? `\n\n${govukBlock}` : '');
    const call2IsReasoning = /^o\d/i.test(model);

    let call2Response = null;
    let call2Ms = 0;
    let call2Err = null;
    let stillMissing2 = [];
    try {
      const call2T0 = Date.now();
      const call2Payload = {
        model,
        tools: [{
          type: 'web_search',
          user_location: { type: 'approximate', country: 'GB', city: 'London', region: 'London', timezone: 'Europe/London' },
          external_web_access: true,
        }],
        tool_choice: 'auto',
        include:     ['web_search_call.action.sources'],
        instructions: call2Instructions,
        input:        body.question,
        max_output_tokens: parseInt(process.env.OPENAI_MAX_TOKENS ?? '8000', 10),
        text: { format: SCHEMA_BC },
      };
      if (call2IsReasoning) call2Payload.reasoning = { effort: process.env.OPENAI_REASONING_EFFORT ?? 'low' };

      const sendCall2 = (note) => fetch(`${baseUrl}/responses`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        body:    JSON.stringify(note ? { ...call2Payload, input: `${body.question}\n\n${note}` } : call2Payload),
        signal:  AbortSignal.timeout(120000),
      });
      const call2Res = await sendCall2();
      call2Ms = Date.now() - call2T0;
      if (call2Res.ok) {
        call2Response = await call2Res.json();
        // Research sections missing (all of them, or one the branch must return): ask once more if there is time; keeps the better reply
        call2Response = await retryMissingResearch({ response: call2Response, branch: 'prompt_branch_2', t0, send: sendCall2 });
        call2Ms = Date.now() - call2T0;
        const sections2 = parseOpenAIResponse(call2Response).sections ?? [];
        if (!hasResearchParts(sections2)) {
          log('call2_missing_parts', { branch: 'prompt_branch_2', attempt: 2, headings: sections2.map(s => String(s?.heading ?? '').slice(0, 40)) });
          call2Err = { status: 200, summary: 'The comparison came back incomplete (the research sections were missing). Try the question again.' };
        } else {
          stillMissing2 = missingResearchParts(sections2, 'prompt_branch_2');     // some, not all: the comparison is kept and says so
          if (stillMissing2.length) log('call2_missing_parts', { branch: 'prompt_branch_2', attempt: 2, missing: stillMissing2 });
        }
      } else {
        const txt = await call2Res.text().catch(() => '');
        call2Err = {
          status:  call2Res.status,
          summary: call2Res.status === 429 ? 'The research provider is rate-limiting requests.' : 'The research provider could not complete the full comparison.',
        };
        log('call2_error', { branch: 'prompt_branch_2', status: call2Res.status, body: txt.slice(0, 200) });
      }
    } catch (err) {
      call2Ms = Date.now() - (Date.now() - call2Ms);
      call2Err = { status: 502, summary: 'The research provider could not complete the request.' };
      log('call2_error', { branch: 'prompt_branch_2', error: err.message });
    }

    // If Call 2 fails, return a degraded response with Call 1 data only
    if (call2Err || !call2Response) {
      const ms = Date.now() - t0;
      log('research_request', {
        status: 'degraded',
        httpStatus: 200,
        branch: 'prompt_branch_2',
        model,
        question: body.question.slice(0, 200),
        ms,
        govuk:  { ms: govukMs, injected: govukBlock.length > 0, chars: govukBlock.length },
        call1:  { ms: qt2Ms, outputTokens: qt2Response?.usage?.output_tokens ?? null },
        call2:  { ms: call2Ms, error: call2Err?.status },
        output: { title: qt2Title, sections: 0 },
      });
      return okResponse({
        status:    'degraded',
        httpStatus: 200,
        title:     qt2Title,
        summary:   qt2Summary + '\n\n_' + (call2Err?.summary ?? 'Full comparison unavailable.') + '_',
        scorecard: qt2Scorecard, verdict: qt2Verdict,
        sections:  [{ heading: '1. Verdict', body: qt2Summary + '\n\n_' + (call2Err?.summary ?? '') + '_', flag: 'none' }],
      });
    }

    // ── Step 4: Assemble and return ──────────────────────────────────────
    const call2Parsed = parseOpenAIResponse(call2Response);
    let call2Sections = call2Parsed.sections ?? [];
    const call2Searches = (call2Response.output ?? []).filter(i => i.type === 'web_search_call').map(i => i.action?.query ?? null).filter(Boolean);

    // Strip AI-generated non-Observation Part A sections (server tables provide data)
    call2Sections = call2Sections.filter(s => {
      if (/^A\d+\./i.test(s.heading ?? '')) {
        if (!/\bObservations?\b/i.test(s.heading ?? '')) return false;
        s.body = (s.body || '').split('\n').filter(l => !l.trim().startsWith('|') && !/^\|?\s*[-:| ]+\s*\|?$/.test(l.trim())).join('\n').trim();
      }
      return true;
    });

    // Server-render Part A tables and interleave with AI observations
    const br2Schools = govukResult?.schools ?? [];
    const partATables = br2Schools.length >= 1 ? renderPartAComparison(br2Schools) : [];
    const interleavedB2 = interleaveVerdicts(partATables, call2Sections);
    let finalSections = withOfficialSources(tagPartLabels(normaliseComparisonTable(interleavedB2, br2Schools.length >= 2 ? br2Schools.map(s => s.identity?.officialName).filter(Boolean) : qt2Title.split(/\s+vs\.?\s+/i))), br2Schools);

    const ms = Date.now() - t0;
    const call2Usage = call2Response?.usage ?? {};

    log('research_request', {
      status: 'completed',
      httpStatus: 200,
      branch: 'prompt_branch_2',
      model,
      question: body.question.slice(0, 200),
      ms,
      govuk:  { ms: govukMs, injected: govukBlock.length > 0, chars: govukBlock.length },
      call1:  { ms: qt2Ms, outputTokens: qt2Response?.usage?.output_tokens ?? null },
      call2:  { ms: call2Ms, outputTokens: call2Usage.output_tokens ?? null, searches: call2Searches.length },
      output: { title: qt2Title, sections: finalSections.length },
    });

    const result2 = {
      status:    'completed',
      httpStatus: 200,
      title:     qt2Title,
      summary:   qt2Summary,
      scorecard: qt2Scorecard, verdict: qt2Verdict,
      sections:  finalSections,
      ...(stillMissing2.length ? { _warning: `Some sections are missing from this comparison: ${stillMissing2.join(', ')}. Ask again if you need them.` } : {}),
    };

    const trace2 = {
      totalMs: ms,
      govuk:  { ms: govukMs, injected: govukBlock.length > 0, chars: govukBlock.length, estimatedTokens: Math.ceil(govukBlock.length / 4) },
      call1:  { ms: qt2Ms, model: qt2Model, inputTokens: qt2Response?.usage?.input_tokens ?? null, outputTokens: qt2Response?.usage?.output_tokens ?? null },
      call2:  { ms: call2Ms, model, inputTokens: call2Usage.input_tokens ?? null, outputTokens: call2Usage.output_tokens ?? null, webSearches: call2Searches.length },
      output: { title: qt2Title, sections: finalSections.length },
    };

    return okResponse(isAdmin ? { ...result2, _trace: trace2 } : result2);
  }

  // ── Branches 3, 4: original single-call flow ───────────────────────────────

  let instructions = getBranchInstructions(body.branch, promptFile);
  const instructionsBase = instructions.length;     // what follows is the data (blocks appended below): the paywall's free answer gives the small model only that

  // Pre-fetch gov.uk data for branch 2 (comparison summary) and
  // branch 3 (area data for server-rendered Part B).
  let govukBlock = '';
  let govukFlags = {};
  let govukMs    = 0;
  let partBSections = [];   // Branch 3 server-rendered area sections
  let b5Facts = '';         // the facts text handed to the model for B5 (to check what it wrote against)
  let partASections = null;  // Branch 3 server-rendered A2 school list
  let areaAssessment = null; // Branch 3: the computed critical reading of that table (area-schools.js assessArea)
  let tailoringUse = null;    // Branch 3: { plan, t, tier } once the parent's wishes have been planned and looked up (branch.3.tailoring)
  let shortlistShown = false; // Branch 3: A3 "Where to look first" was built in code (branch.3.shortlist)
  let areaSourcesUsed = null; // Branch 3: which government sources actually fed the tables (for the C4 sources list)

  if (body.branch === 'prompt_branch_2') {
    try {
      const govukT0 = Date.now();
      const govukResult = await fetchGovDataForPrompt(body.question, body.branch, apiKey, baseUrl, model);
      govukBlock = govukResult?.block  ?? '';
      govukFlags = govukResult?.flags  ?? {};
      govukMs = Date.now() - govukT0;
      if (govukBlock) instructions += govukBlock;
    } catch (err) {
      log('govuk_inject_error', { branch: body.branch, error: err.message });
    }
  }

  if (body.branch === 'prompt_branch_3') {
    try {
      const govukT0 = Date.now();
      // What matters to the parent (branch.3.tailoring): a small model plans which facts the wishes need. Started NOW so it runs while the schools are fetched.
      const matters = isOn(features, 'branch.3.tailoring') ? mattersFrom(body.question) : '';
      const planP = matters ? planTailoring({ matters, apiKey, baseUrl, model: process.env.OPENAI_PLANNER_MODEL || model, log }) : Promise.resolve(null);
      // Extract a UK postcode from the question.
      let postcode = null;
      const fullPcMatch = body.question?.match(/\b([A-Z]{1,2}\d{1,2}[A-Z]?)\s*(\d[A-Z]{2})\b/i);
      if (fullPcMatch) {
        postcode = fullPcMatch[1] + ' ' + fullPcMatch[2];
      } else {
        const outMatch = body.question?.match(/\b([A-Z]{1,2}\d{1,2}[A-Z]?)\b/i);
        if (outMatch && /^[A-Z]{1,2}\d/i.test(outMatch[1])) {
          postcode = outMatch[1];
        }
      }
      // What the reader typed, when it is a place NAME and not a postcode ("Belsize Park"): the origin note then says the postcode used is the
      // one nearest the middle of it. A name that cannot be found gets a plain request for a postcode and NO model call (nothing is invented).
      let askedPlace = null;
      if (!postcode && isOn(features, 'branch.3.place_lookup')) {
        const phrase = placePhrase(body.question);
        const place = phrase ? await resolvePlace(phrase, safeFetchJson) : null;
        const pc = place ? await nearestPostcode(place.lat, place.lon, safeFetchJson) : null;
        log('place_lookup', { found: !!pc, source: place?.source ?? null, phraseChars: phrase.length });
        if (pc) { postcode = pc; askedPlace = phrase; }
      }
      if (postcode && askedPlace && walesOn && await isWelshPostcode(postcode, safeFetchJson).catch(() => false)) return walesNotice('place');
      if (!postcode) {
        log('research_request', { status: 'needs_postcode', httpStatus: 200, branch: body.branch });
        return okResponse({ status: 'needs_postcode', httpStatus: 200, ...NEEDS_POSTCODE, scorecard: [], sections: [] });
      }
      if (postcode) {
        // Resolve outward-only codes to a real postcode first
        let lookupPc = postcode;
        if (/^[A-Z]{1,2}\d{1,2}[A-Z]?$/i.test(postcode)) {
          try {
            const ocRes = await fetch(`https://api.postcodes.io/outcodes/${encodeURIComponent(postcode)}`);
            if (ocRes.ok) {
              const ocJson = await ocRes.json();
              const r = ocJson?.result;
              const nearest = await nearestPostcode(r?.latitude, r?.longitude, safeFetchJson);
              if (nearest) lookupPc = nearest;
            }
          } catch (_) {}
        }

        const area = await getAreaData(lookupPc);
        // Every distance on the page is measured from ONE postcode: say which (the one typed, or the one nearest the middle of the area typed)
        const usedPc = String(area?.postcode ?? lookupPc).toUpperCase();
        const origin = originNote({ asked: askedPlace ?? postcode, used: usedPc });
        const whereLabel = placeLabel({ asked: askedPlace ?? postcode, used: usedPc });      // what the section intros say: plain postcode, or "…(approximate centre of SE16)"
        partBSections = renderPartBArea(area);
        govukMs = Date.now() - govukT0;

        // Schools within a mile (any postcode district), sorted and banded by code (area-schools.js; TD-008 index)
        const lat = area?.lat, lon = area?.lon;
        // Crime (Police UK) runs alongside the schools: 7 small requests, never blocks the report
        const crimeP = lat != null && lon != null
          ? fetchCrimeSummary(lat, lon, { fetchJson: (u) => safeFetchJson(u), log }).catch((err) => { log('crime_fail', { reason: String(err?.message ?? err).slice(0, 120) }); return null; })
          : null;
        let stationsP = null;      // set below, once the schools are known: they share ONE router request
        if (lat != null && lon != null) {
          const isOpen = (s) => !s['EstablishmentStatus (name)'] || /open/i.test(s['EstablishmentStatus (name)']);
          let candidates = fetchSchoolsInArea(lat, lon, RADIUS_MILES, 80).filter(isOpen);
          let widened = false;
          if (candidates.length < 3) { candidates = fetchSchoolsInArea(lat, lon, 2, 80).filter(isOpen); widened = true; }
          const where = usedPc;
          // ONE walking-route request for the whole search: every school AND the nearest stations. The free router holds a second request
          // for about 10 s (it times out), so two separate requests meant one table always fell back to straight-line distances.
          const walkingP = fetchWalkingBatch({ lat, lon }, [...candidates, ...stationDestinations({ lat, lon })])
            .catch((err) => ({ map: null, reason: String(err?.message ?? err).slice(0, 80) }));
          // Nearest stations (bundled NaPTAN register), walking times from that same request
          stationsP = walkingP.then((walking) => buildStationRows({ origin: { lat, lon }, log, walking }))
            .catch((err) => { log('stations_fail', { reason: String(err?.message ?? err).slice(0, 120) }); return null; });
          if (candidates.length) {
            try {
              const { rows, walkingAvailable, walkingReason } = await buildAreaSchoolRows({
                origin: { lat, lon }, schools: candidates, walking: await walkingP,
                deps: { fetchJson: (u) => safeFetchJson(u), getOfsted: (urn) => getOfstedData(urn, { light: true }), isiLookup: isiFor, national: NATIONAL_AVG, log },
              });
              // A phase with no state school inside the mile (often secondary) is looked for further out, straight-line, nearest first (branch.3.further_out)
              let furtherRows = null;                 // null = no wider search was made
              const missing = missingPhases(rows);
              if (missing.length && isOn(features, 'branch.3.further_out')) {
                try {
                  const far = nearestOfPhases(fetchSchoolsInArea(lat, lon, FURTHER_MILES, 800).filter(isOpen), missing, rows);
                  furtherRows = [];
                  if (far.length) furtherRows = (await buildAreaSchoolRows({ origin: { lat, lon }, schools: far, walking: { map: null, reason: 'not requested' }, deps: { fetchJson: (u) => safeFetchJson(u), getOfsted: (urn) => getOfstedData(urn, { light: true }), isiLookup: isiFor, national: NATIONAL_AVG, log } })).rows;
                  log('area_further_out', { missing, found: furtherRows.length });
                } catch (err) { log('area_further_out_error', { error: String(err?.message ?? err).slice(0, 160) }); furtherRows = null; }
              }
              const plan = matters ? await planP : null;
              const tailoring = plan ? applyTailoring(plan, rows, furtherRows ?? []) : null;
              // FREE or FULL (platform.paywall): the free answer shows no extra columns and no ranked list, only the wish lines; it is a true subset of the full one
              const tailTier = tier === 'free' ? 'free' : 'full';        // the paywall's free answer, or the full one (also after an unlock)
              const shown = forTier(tailoring, tailTier);
              if (tailoring) tailoringUse = { plan, t: shown, tier: tailTier };
              const a2Section = renderAreaSchools(rows, { where: whereLabel, walkingAvailable, walkingReason, widened, origin, further: furtherRows ?? [], extra: shown?.columns ?? [] });
              if (a2Section) {
                a2Section._partLabel = 'Part A — Official Record';
                partASections = [a2Section];
                instructions += areaSchoolsModelBlock(rows, where, NATIONAL_AVG, furtherRows);
                // A3, "Where to look first" (branch.3.shortlist): the shortlist is chosen by rule from the rows, the model writes nothing in it
                if (isOn(features, 'branch.3.shortlist')) {
                  const a3Section = renderShortlist(rows, { where: whereLabel, walkingAvailable });
                  partASections.push(a3Section);
                  shortlistShown = true;
                  instructions += shortlistModelBlock(a3Section);
                }
                // The parent's own priority: a ranked list by the one figure they asked about (code, never the model), and what the model may say about it
                const ranked = renderRankedList(shown, { walkingAvailable });
                if (ranked) partASections.push(ranked);
                const wishes = renderWishes(plan, tailoring, tailTier);
                if (wishes) partASections.push(wishes);
                if (tailoring && (tailoring.columns.length || tailoring.unmet.length)) instructions += tailoringModelBlock(matters, tailoring, [...rows, ...(furtherRows ?? [])], tailTier);
                areaAssessment = assessArea(rows, furtherRows);
                log('area_schools_ok', { where, candidates: candidates.length, banded: rows.filter(r => r.bands?.overall).length, walkingAvailable, widened });
              }
            } catch (err) {
              // Never lose the list: fall back to the plain one
              log('area_schools_error', { error: String(err.message ?? err).slice(0, 200) });
              const a2Section = renderPartASchools(candidates, postcode, null);
              if (a2Section) { a2Section._partLabel = 'Part A — Official Record'; partASections = [a2Section]; }
            }
          }
        }
        if (crimeP) {
          const crime = await crimeP;
          const stations = await stationsP;
          partBSections = renderPartBArea(area, { crime, stations, where: whereLabel });
          instructions += crimeModelBlock(crime) + stationsModelBlock(stations);
          areaSourcesUsed = { crime: crime?.status === 'ok', census: !!area?.census, imd: !!area?.imd, income: !!area?.income, pricePaid: !!area?.pricePaid, stations: !!stations?.rows?.length };
        }
        // B5 (branch.3.area_assessment): the model reads what B1-B4 say. Handed the text the parent sees, and only when the feature is on
        if (isOn(features, 'branch.3.area_assessment') && partBSections.length) { b5Facts = areaAssessmentModelBlock(partBSections, area); instructions += b5Facts; }
      }
    } catch (err) {
      log('govuk_inject_error', { branch: body.branch, error: err.message });
    }
  }

  const isReasoningModel = /^o\d/i.test(model);
  const webSearchOn = body.branch !== 'prompt_branch_3' || isOn(features, 'branch.3.web_admissions');

  // The paywall's FREE answer for Branch 3: ONE small call (no web search tool, no tool use at all) that writes the title and summary from the data;
  // the tables are built by code. The full run (webSearchOn, the big schema) happens only on an unlock.
  const areaFree = tier === 'free' && body.branch === 'prompt_branch_3';

  let apiResponse;
  let openaiMs = 0;
  try {
    const openaiT0 = Date.now();
    const requestPayload = areaFree ? {
      model: process.env.OPENAI_QUICK_TAKE_MODEL ?? model,
      tool_choice: 'none',
      instructions: applyPromptFeatures(AREA_QUICK_TAKE_INSTRUCTIONS + instructions.slice(instructionsBase), features),
      input: body.question,
      max_output_tokens: 2000,
      text: { format: quickTakeSchema(false) },
      ...(/^o\d/i.test(process.env.OPENAI_QUICK_TAKE_MODEL ?? model) ? { reasoning: { effort: 'low' } } : {}),
    } : {
      model,
      // Web search. Branch 3 only gets it when branch.3.web_admissions is ON (then it MUST search: it skipped it when merely allowed, and
      // so checked nothing). Off = the tool is not in the request at all, so no search calls, no search results in the context, no tokens.
      ...(webSearchOn ? {
        tools: [{
          type: 'web_search',
          user_location: { type: 'approximate', country: 'GB', city: 'London', region: 'London', timezone: 'Europe/London' },
          external_web_access: true,
        }],
        tool_choice: body.branch === 'prompt_branch_3' ? 'required' : 'auto',
        include: ['web_search_call.action.sources'],
      } : {}),
      instructions: applyPromptFeatures(instructions, features),       // text that belongs to a feature that is off is not sent
      input: body.question,
      max_output_tokens: parseInt(process.env.OPENAI_MAX_TOKENS ?? '8000', 10),
      text: { format: RESPONSE_SCHEMA },
    };
    if (isReasoningModel) {
      requestPayload.reasoning = { effort: process.env.OPENAI_REASONING_EFFORT ?? 'low' };
    }

    const res = await fetch(`${baseUrl}/responses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body: JSON.stringify(requestPayload),
      signal: AbortSignal.timeout(areaFree ? 40000 : 110000),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const summary =
        res.status === 401 || res.status === 403 ? 'The research provider rejected the API key. Check OPENAI_API_KEY.' :
        res.status === 429 ? 'The research provider is rate-limiting requests. Try again shortly.' :
        'The research provider could not complete the request.';
      log('research_request', { status: 'upstream_error', httpStatus: res.status, branch: body.branch, model, ms: Date.now() - t0 });
      return okResponse({ status: 'upstream_error', httpStatus: res.status, title: 'Research provider error', summary, scorecard: [], sections: [{ heading: 'What happened', body: text.slice(0, 400), flag: 'none' }] });
    }

    apiResponse = await res.json();
    openaiMs = Date.now() - openaiT0;
  } catch (err) {
    const timedOut = err.name === 'TimeoutError' || err.message?.includes('timed out');
    log('research_request', { status: timedOut ? 'timeout' : 'upstream_error', httpStatus: timedOut ? 504 : 502, branch: body.branch, model, ms: Date.now() - t0 });
    return okResponse({
      status: 'upstream_error',
      httpStatus: timedOut ? 504 : 502,
      title: 'Research provider error',
      summary: timedOut ? 'The research provider timed out. Try again.' : 'The research provider could not complete the request.',
      scorecard: [],
      sections: [{ heading: 'What happened', body: err.message ?? 'Unknown error', flag: 'none' }],
    });
  }

  const result = parseOpenAIResponse(apiResponse);
  if (areaFree && result.status !== 'upstream_invalid_format') { result.sections = []; result.scorecard = []; delete result.verdict; }      // the small call writes only title and summary: the rest is built by code below

  // Whatever the model wrote, a sentence saying it cannot see a fact we hold (or are keeping for the full report) is taken out: the wish lines say the true thing
  if (tailoringUse) {
    const words = coveredWords(tailoringUse.plan, { columns: tailoringUse.tier === 'full' ? tailoringUse.t.columns : [], withheld: tailoringUse.t.withheld ?? [] });
    let removed = 0;
    if (typeof result.summary === 'string') { const r = scrubInabilityClaims(result.summary, words); result.summary = r.text; removed += r.removed; }
    for (const sec of result.sections ?? []) { if (typeof sec.body === 'string') { const r = scrubInabilityClaims(sec.body, words); sec.body = r.text; removed += r.removed; } }
    if (removed) log('inability_claim_removed', { count: removed, tier: tailoringUse.tier });
  }

  // Branch 3: the headline and scorecard are COMPUTED from the table (the model's were too kind), and "Child fit" is not a table row
  if (areaAssessment) {
    result.scorecard = areaScorecard(areaAssessment);
    if (isOn(features, 'platform.verdict_block')) result.verdict = areaVerdict(areaAssessment, body.question);   // computed, no model
    result.summary = summaryWithRealityCheck(result.summary, areaAssessment);
    // the shortlist is built in code: any shortlist or grid the model wrote anyway is dropped, only its Child fit and Admissions notes stay
    if (shortlistShown) result.sections = (result.sections ?? []).filter(sec => !/^A3\./i.test(sec.heading ?? '') || /^A3\.\s*(Child fit|Admissions notes)/i.test(sec.heading ?? ''));
    for (const sec of result.sections ?? []) {
      if (/^A3\./i.test(sec.heading ?? '')) sec.body = liftChildFitOut(sec.body);
      if (/^A4\./i.test(sec.heading ?? '')) sec.body = splitStrengthsWeaknesses(sec.body);
      if (/^C1\./i.test(sec.heading ?? '')) sec.body = alignC1Ratings(sec.body, result.scorecard);   // same ratings as the header
    }
    // C4 is written by code from what was actually fetched; the model's own list contained URLs it never retrieved
    const hasSecondary = (result.sections ?? []).some(sec => /^Secondary Sources$/i.test(sec.heading ?? ''));
    for (const sec of result.sections ?? []) {
      if (/^(C4\.\s*)?(Primary )?Sources?$/i.test(sec.heading ?? '')) { sec.heading = 'C4. Sources'; sec.body = branch3Sources(areaSourcesUsed ?? {}, { hasSecondary, webResearch: webSearchOn }); }
    }
  }

  // The free answer lists its sources too (built by code from what was fetched; no web research was done)
  if (areaFree && areaAssessment) (result.sections ??= []).push({ heading: 'C4. Sources', body: branch3Sources(areaSourcesUsed ?? {}, { hasSecondary: false, webResearch: false }), flag: 'none' });

  // Branch 3: insert server-rendered A2 after AI's A1 (Direct Answer)
  if (partASections && result.sections) {
    const a1Idx = result.sections.findIndex(s => /^A1\./i.test(s.heading ?? ''));
    const insertAt = a1Idx >= 0 ? a1Idx + 1 : 0;
    result.sections = [...result.sections.slice(0, insertAt), ...partASections, ...result.sections.slice(insertAt)];
  }

  // Apply deterministic flag overrides from structured data
  if (result.sections && Object.keys(govukFlags).length) {
    for (const s of result.sections) {
      if (govukFlags[s.heading] !== undefined) s.flag = govukFlags[s.heading];
    }
  }

  // Branch 3, B5 (branch.3.area_assessment): the model writes it among its sections; take it out here. It is placed after B4 only when
  // the feature is on AND there were area figures to read (without the facts block it would be invented), otherwise it is dropped.
  let b5 = null;
  if (body.branch === 'prompt_branch_3') {
    const taken = takeB5(result.sections ?? []);
    result.sections = taken.rest;
    const featureOn = isOn(features, 'branch.3.area_assessment');
    if (taken.b5 && featureOn && partBSections.length) {
      b5 = taken.b5;
      // logged, never changes the page: how many numbers B5 uses, which of them are NOT in the figures the model was given, and market words in the bottom line
      const check = b5Check(b5.body, b5Facts);
      log('b5_check', { numbers: check.numbers, ungrounded: check.ungrounded.slice(0, 10), ungroundedCount: check.ungrounded.length, bannedInBottomLine: check.bannedInBottomLine });
    }
    else if (taken.b5) log('b5_dropped', { reason: featureOn ? 'no_area_figures' : 'feature_off' });
    else if (featureOn && partBSections.length && !areaFree) log('b5_missing', { branch: body.branch });
  }

  // Insert server-rendered Part B sections (Branch 3 area data), then B5, between the last A-section and the first C-section.
  if (partBSections.length) {
    partBSections[0]._partLabel = 'Part B — Area Data';
    const sections = result.sections ?? [];
    const firstC = sections.findIndex(sec => /^C\d+\./i.test(sec.heading ?? ''));
    const insertIdx = firstC >= 0 ? firstC : sections.length;
    result.sections = [...sections.slice(0, insertIdx), ...partBSections, ...(b5 ? [b5] : []), ...sections.slice(insertIdx)];
  }

  // Tag part labels (Part A and Part C from AI output)
  result.sections = tagPartLabels(result.sections ?? []);

  const ms = Date.now() - t0;
  const webSearches = (apiResponse.output ?? []).filter(i => i.type === 'web_search_call').map(i => i.action?.query ?? null).filter(Boolean);
  const usage = apiResponse.usage ?? {};

  const trace = {
    totalMs: ms,
    govuk:  { ms: govukMs, injected: govukBlock.length > 0, chars: govukBlock.length, estimatedTokens: Math.ceil(govukBlock.length / 4) },
    openai: { ms: openaiMs, inputTokens: usage.input_tokens ?? null, outputTokens: usage.output_tokens ?? null, webSearches },
    output: { status: result.status, title: result.title ?? null, sections: result.sections?.length ?? 0 },
  };

  log('research_request', {
    status:    result.status,
    httpStatus: result.httpStatus ?? 200,
    branch:    body.branch,
    model,
    question:  body.question.slice(0, 200),
    ms,
    govuk:  { ms: trace.govuk.ms, injected: trace.govuk.injected, chars: trace.govuk.chars, estimatedTokens: trace.govuk.estimatedTokens },
    openai: { ms: trace.openai.ms, inputTokens: trace.openai.inputTokens, outputTokens: trace.openai.outputTokens, searches: webSearches.length },
    output: trace.output,
  });

  if (areaFree && result.status === 'completed') {
    return okResponse(freeAnswer({ branch: body.branch, question: body.question, header: { title: result.title, summary: result.summary, scorecard: result.scorecard, verdict: result.verdict }, sections: result.sections ?? [], testUnlockOn, fakeDoorOn, lockData }));
  }
  return okResponse(isAdmin ? { ...result, _trace: trace } : result);
}
