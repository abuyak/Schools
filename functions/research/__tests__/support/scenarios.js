/**
 * The acceptance matrix: one entry per recorded scenario. `npm run record-cassettes` runs each against the live
 * government sources (model scripted) and saves fixtures/http/<name>.json; the acceptance tests replay it.
 * Re-record when DfE publishes a new year or an upstream changes shape — and review the diff: that is the point.
 */
export const SCENARIOS = [
  // Branch 1 — one school, across school types
  { name: 'b1-redriff-primary',     branch: 'prompt_branch_1', question: 'Tell me about Redriff Primary School' },
  { name: 'b1-reigate-secondary',   branch: 'prompt_branch_1', question: 'Tell me about Reigate School' },
  { name: 'b1-caterham-independent', branch: 'prompt_branch_1', question: 'Tell me about Caterham School' },
  { name: 'b1-unknown-school',      branch: 'prompt_branch_1', question: 'Tell me about Zzqx Vwrp Academy' },
  // Branch 2 — comparisons, including a mixed-phase pair
  { name: 'b2-caterham-vs-ucs',     branch: 'prompt_branch_2', question: 'Compare Caterham School and University College School' },
  { name: 'b2-redriff-vs-reigate',  branch: 'prompt_branch_2', question: 'Redriff Primary School vs Reigate School' },
  // Branch 3 — an area
  { name: 'b3-se16-area',           branch: 'prompt_branch_3', question: 'What are the schools like near SE16 5LQ?' },
  // Branch 3 — an area with primary schools only inside a mile (the nearest secondaries are looked for further out)
  { name: 'b3-primary-only',       branch: 'prompt_branch_3', question: 'What are the schools like near KT4 8PG?' },
  // Branch 4 — admissions strategy
  { name: 'b4-southwark-backup',    branch: 'prompt_branch_4', question: 'Plan backup options for secondary school admissions in Southwark', env: { FEATURES: 'branch.4:on' } }   // Branch 4 is off by default,
];

export const eventFor = (s, extras = {}) => ({ body: JSON.stringify({ branch: s.branch, question: s.question, ...extras }) });
export const ENV = { OPENAI_API_KEY: 'test-key', OPENAI_BASE_URL: 'https://api.openai.test/v1', GOVUK_VERBOSE_LOGS: '0', ROUTER_MIN_GAP_MS: '0', ROUTER_BACKOFF_MS: '0' };   // no real waiting for the walking router in tests
