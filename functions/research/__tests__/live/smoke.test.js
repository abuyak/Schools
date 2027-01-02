/**
 * Smoke tests — hit the real deployed Lambda and verify response shape.
 * Uses real OpenAI calls (three searches, one per branch), so costs a few cents per run.
 *
 * Run locally:  npm run test:smoke
 * Run in CI:    set LAMBDA_URL env var, then npm run test:smoke
 */

const LAMBDA_URL =
  process.env.LAMBDA_URL ||
  'https://ep6az35owvnis2c6n6wcl7axyy0elrlh.lambda-url.eu-west-2.on.aws/';

const TIMEOUT_MS = 120_000; // Lambda can take up to 110s

/** Retry a fetch-based call up to maxAttempts times on 5xx responses. */
async function fetchWithRetry(url, options, { maxAttempts = 3, delayMs = 3000 } = {}) {
  let lastRes;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    lastRes = await fetch(url, options);
    if (lastRes.status < 500) return lastRes;
    if (attempt < maxAttempts) {
      console.warn(`Attempt ${attempt} got ${lastRes.status} — retrying in ${delayMs}ms…`);
      await new Promise(r => setTimeout(r, delayMs));
    }
  }
  return lastRes;
}

import { resolveFeatures } from '../../features.js';

describe('Smoke — deployed Lambda', () => {

  // A deploy sets the Lambda's FEATURES from the GitHub variable of the same name (CI passes it to this job too), so right after one the
  // live flags must be exactly the defaults with that variable applied. This catches a stray console override, and proves the variable arrived.
  test('GET /api/features reports exactly the flags the deploy was told to set', async () => {
    const res = await fetchWithRetry(new URL('api/features', LAMBDA_URL).toString(), { method: 'GET', signal: AbortSignal.timeout(15_000) });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(body.features).toEqual(resolveFeatures({ setting: (process.env.FEATURES ?? '').replace(/\s+/g, '') }).flags);
  });

  // One pre-defined search per branch (owner, 2026-12-09: "I'd rather test each branch against pre-defined search"). Real model calls, a few cents each.
  // With SMOKE_ADMIN_KEY set (CI) the request carries the admin key and `_smoke`, which bypasses the visitor limit and marks the log lines so the
  // analytics leave the test out; without it (a run from a laptop) the request is an ordinary one and counts against the daily limit.
  const SMOKE_KEY = process.env.SMOKE_ADMIN_KEY;
  const RATINGS = ['strong', 'good', 'mixed', 'weak', 'unknown'];
  const ask = async (branch, question) => {
    const res = await fetchWithRetry(LAMBDA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // `src` tags the call as our own (utm_source=internal, internal-traffic.js), so the dashboards leave it out even when the admin key does not match the site's
      // (then the call is an ordinary visitor's and the `smoke` mark is not applied).
      body: JSON.stringify({ branch, question, src: { source: 'internal', medium: 'smoke' }, ...(SMOKE_KEY ? { _adminKey: SMOKE_KEY, _smoke: true } : {}) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('completed');
    return body;
  };
  const headings = (b) => (b.sections ?? []).map(x => x.heading);
  const common = (b) => {
    expect(typeof b.title === 'string' && b.title.length > 0).toBe(true);
    expect(typeof b.summary === 'string' && b.summary.length > 0).toBe(true);
    expect(b.summary).not.toMatch(/\b(I|I'm|I've|I'll|my)\b/);          // the voice rule: School Scanner is never "I"
    expect(Array.isArray(b.sections) && b.sections.length > 0).toBe(true);
  };
  // The official list is the first area of the ONE "Sources" section (mergeSourceSections, 2027-01-02)
  const expectOfficialSources = (b) => {
    const src = (b.sections ?? []).filter(x => /^(?:C\d+\.\s*)?(?:Official )?Sources$/.test(x.heading));
    expect(src).toHaveLength(1);
    expect(src[0].body).toMatch(/Government data used in the tables|\*\*Official data\*\*/);
    expect(src[0].body).toMatch(/gov\.uk/);
  };
  const scorecardOk = (b) => {
    expect(Array.isArray(b.scorecard) && b.scorecard.length > 0).toBe(true);
    for (const c of b.scorecard) expect(RATINGS).toContain(c.rating);
  };

  test('Branch 1, one school: a completed answer with a scorecard and the official sources', async () => {
    const b = await ask('prompt_branch_1', 'Tell me about Redriff Primary School');
    common(b); scorecardOk(b);
    expect(b.title).toMatch(/Redriff/);
    expectOfficialSources(b);
  }, TIMEOUT_MS);

  test('Branch 2, two schools: a completed comparison naming both, with a scorecard and the official sources', async () => {
    const b = await ask('prompt_branch_2', 'Redriff Primary School vs Reigate School');
    common(b); scorecardOk(b);
    expect(b.title).toMatch(/Redriff/); expect(b.title).toMatch(/Reigate/);
    expectOfficialSources(b);
  }, TIMEOUT_MS);

  test('Branch 3, an area with a wish: the table of nearby schools, the shortlist, and the wish answered by a column, a ranked list and a line', async () => {
    const b = await ask('prompt_branch_3', 'What are the schools like near SE16 5LQ? What matters to me: the school with the most drama students at GCSE');
    common(b);
    const sec = (h) => (b.sections ?? []).find(x => x.heading === h);
    const a2 = sec('A2. Nearby Schools');
    expect(a2).toBeDefined();
    expect((a2.body.match(/^\| \*\*/gm) ?? []).length).toBeGreaterThanOrEqual(5);        // a real table of schools
    expect(a2.body).toMatch(/GCSE drama entries/);                                        // the wish became a column
    expect(headings(b)).toEqual(expect.arrayContaining(['A3. Where to look first', 'A3. Your Priority', 'A3. Your Wishes']));
    expect(JSON.stringify(b)).not.toMatch(/drama[^.]{0,80}cannot be checked|cannot (check|see) [^.]{0,40}drama/i);
  }, TIMEOUT_MS);

  test('returns 400 for a missing branch', async () => {
    const res = await fetch(LAMBDA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Tell me about Eton' }),
      signal: AbortSignal.timeout(10_000),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.details).toContain('Missing branch.');
  }, 15_000);

  test('returns 400 for an unsupported branch', async () => {
    const res = await fetch(LAMBDA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ branch: 'prompt_branch_99', question: 'Test' }),
      signal: AbortSignal.timeout(10_000),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.details).toContain('Branch is not supported.');
  }, 15_000);

});
