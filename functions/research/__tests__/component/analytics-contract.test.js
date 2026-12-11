/**
 * Analytics contract — seam 9 in docs/architecture.html.
 *
 * The CloudWatch dashboard (template.yaml → AnalyticsDashboard) reads events and fields BY NAME. Rename
 * `branch` or `ms` in the handler and a chart goes blank with no error anywhere. This test parses the
 * dashboard's own queries, drives the real handler to produce each event, and checks that every event and
 * field the dashboard reads is actually emitted.
 */
import { jest } from '@jest/globals';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

await jest.unstable_mockModule('../../govuk.js', () => ({
  fetchGovDataForPrompt: jest.fn().mockResolvedValue({ block: '', quickTakeBlock: '', flags: {}, schools: [] }),
  renderPartA: jest.fn().mockReturnValue([]),
  renderPartAComparison: jest.fn().mockReturnValue([]),
  computeFlags: jest.fn().mockReturnValue({}),
  getAreaData: jest.fn().mockResolvedValue(null),
  renderPartBArea: jest.fn().mockReturnValue([]),
  fetchSchoolsInArea: jest.fn().mockReturnValue([]),
  renderPartASchools: jest.fn().mockReturnValue(null),
  getOfstedData: jest.fn().mockResolvedValue(null),
  safeFetchJson: jest.fn().mockResolvedValue(null),
  NATIONAL_AVG: { KS2: { PTRWM_EXP: 62 }, KS4: { ATT8SCR: 46.1 } },
  correctDeprivationRow: jest.fn((card) => card),
  imdPlain: jest.fn(() => ''),
  imdDirectionWrong: jest.fn().mockReturnValue(false),
}));
const mockFetch = jest.fn();
global.fetch = mockFetch;
const { handler } = await import('../../index.js');

const __dir = dirname(fileURLToPath(import.meta.url));
const TEMPLATE = readFileSync(join(__dir, '..', '..', '..', '..', 'template.yaml'), 'utf8');

// ── what the dashboard reads ────────────────────────────────────────────────
// One entry per widget query: the events it selects (event + optional status) and the fields it reads.
//   `all`  fields are read from every selected event          (fields …, by x, pct(x, …), filter x = '…')
//   `some` fields are guarded by ispresent()/strlen(), so they only need to exist on some selected events
function dashboardQueries() {
  return [...TEMPLATE.matchAll(/"query":\s*"([^"]+)"/g)].map(m => m[1]).flatMap((q) => {
    const event = q.match(/event = '(\w+)'/)?.[1];
    if (!event) return [];
    const status = q.match(/status = '(\w+)'/)?.[1] ?? null;
    const all = new Set(), some = new Set();
    for (const m of q.matchAll(/\bfields ([^|]+)/g)) m[1].split(',').forEach(f => all.add(f.trim().split(/\s+/)[0]));
    for (const m of q.matchAll(/\bby (\w+)\b(?!\()/g)) all.add(m[1]);                     // `by bin(1d)` is a function, not a field
    for (const m of q.matchAll(/pct\((\w+),/g)) all.add(m[1]);
    if (status) all.add('status');
    for (const m of q.matchAll(/(?:ispresent|strlen)\((\w+)\)/g)) some.add(m[1]);
    some.forEach(f => all.delete(f));
    return [{ query: q.replace(/^SOURCE '[^']+' \| /, ''), event, status, all: [...all], some: [...some] }];
  });
}

// ── drive the real handler and capture what it logs ─────────────────────────
function capture() {
  const entries = [];
  const real = console.log;
  console.log = (line) => { try { entries.push(JSON.parse(line)); } catch { /* not JSON */ } };
  return { entries, stop: () => { console.log = real; } };
}
const ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
const QT = { output_text: JSON.stringify({ title: 'T', summary: 'S', scorecard: [{ dimension: 'D', rating: 'good', note: 'n' }] }), output: [] };
const BC = { output_text: JSON.stringify({ sections: [{ heading: 'B1. Pupil Experience', body: 'x' }] }), output: [] };
const ONE = { output_text: JSON.stringify({ title: 'T', summary: 'S', scorecard: [], sections: [{ heading: 'C1. Verdict', body: 'x' }] }), output: [] };

async function emitted() {
  process.env.OPENAI_API_KEY = 'test-key';
  process.env.FEATURES = 'branch.4:on';          // Branch 4 is off by default; this test exercises it
  const { entries, stop } = capture();
  try {
    mockFetch.mockReset().mockResolvedValueOnce(ok(QT)).mockResolvedValueOnce(ok(BC));
    await handler({ body: JSON.stringify({ branch: 'prompt_branch_1', question: 'Tell me about Redriff Primary School' }) });
    mockFetch.mockReset().mockResolvedValue(ok(ONE));
    await handler({ body: JSON.stringify({ branch: 'prompt_branch_4', question: 'Plan backup options for Southwark' }) });
    await handler({
      body: JSON.stringify({ event: 'feedback_submit', branch: 'prompt_branch_1', section: 'A3. Academic Performance', rating: 'up', text: 'good', email: 'a@b.c' }),
      requestContext: { http: { method: 'POST', path: '/api/feedback' } },
    });
    // The dashboard leaves out OUR traffic by two marks the handler must really emit: `internal` (the utm_source=internal tag) on questions and events,
    // and `smoke` (an admin-keyed `_smoke` request) on questions.
    mockFetch.mockReset().mockResolvedValueOnce(ok(QT)).mockResolvedValueOnce(ok(BC));
    await handler({ body: JSON.stringify({ branch: 'prompt_branch_1', question: 'Tell me about Redriff Primary School', src: { source: 'internal' } }) });
    await handler({
      body: JSON.stringify({ event: 'page_view', src: { source: 'internal' } }),
      requestContext: { http: { method: 'POST', path: '/api/analytics/click' } },
    });
    process.env.ADMIN_KEY = 'contract-test-key';
    mockFetch.mockReset().mockResolvedValueOnce(ok(QT)).mockResolvedValueOnce(ok(BC));
    await handler({ body: JSON.stringify({ branch: 'prompt_branch_1', question: 'Tell me about Redriff Primary School', _adminKey: 'contract-test-key', _smoke: true }) });
    delete process.env.ADMIN_KEY;
  } finally { stop(); delete process.env.FEATURES; }
  return entries;
}

describe('the dashboard and the handler agree', () => {
  const queries = dashboardQueries();
  let entries;
  beforeAll(async () => { entries = await emitted(); });

  test('the dashboard parses: widgets read research_request and feedback', () => {
    expect([...new Set(queries.map(q => q.event))].sort()).toEqual(['feedback', 'research_request']);
    expect(queries.length).toBeGreaterThanOrEqual(8);
  });

  test.each(dashboardQueries().map(q => [q.query, q]))('widget: %s', (_label, q) => {
    const selected = entries.filter(e => e.event === q.event && (!q.status || e.status === q.status));
    expect(selected.length).toBeGreaterThan(0);                         // the handler emits what the widget selects
    for (const f of q.all) {                                            // …and every selected event has every field the widget reads
      const lacking = selected.filter(e => !(f in e)).map(e => `${e.event}/${e.status ?? ''}/${e.branch ?? ''}`);
      expect({ field: f, lacking }).toEqual({ field: f, lacking: [] });
    }
    for (const f of q.some) expect({ field: f, present: selected.some(e => f in e) }).toEqual({ field: f, present: true });
  });

  test('every completed research_request has a numeric duration and a known branch (latency + branch charts)', () => {
    const done = entries.filter(x => x.event === 'research_request' && x.status === 'completed');
    expect(done.length).toBeGreaterThanOrEqual(2);
    for (const e of done) {
      expect(typeof e.ms).toBe('number');
      expect(['prompt_branch_1', 'prompt_branch_2', 'prompt_branch_3', 'prompt_branch_4']).toContain(e.branch);
    }
  });
});
