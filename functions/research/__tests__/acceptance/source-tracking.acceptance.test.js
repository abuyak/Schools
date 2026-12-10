/**
 * ACCEPTANCE: where a visit came from, through the real handler. The page sends `src: { source, medium, campaign, ref }`; the question's log line and the
 * analytics event carry the cleaned values as utm_source, utm_medium, utm_campaign and ref_host, only while platform.analytics is on, and only the usable ones.
 */
import { runScenario } from '../support/run-scenario.js';
import { handler } from '../../index.js';

const SLOW = 120_000;
const FIELDS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'ref_host'];
const questionLines = (r) => r.logs.filter(l => l.event === 'research_request');
const SRC = { source: 'Facebook', medium: 'paid', campaign: 'Primary Deadline Jan', term: "Is my child's school good", ref: 'm.facebook.com' };
const CLEAN = { utm_source: 'facebook', utm_medium: 'paid', utm_campaign: 'primary-deadline-jan', utm_term: 'is-my-childs-school-good', ref_host: 'm.facebook.com' };

describe('source on the question\'s log line', () => {
  test('cleaned values are on every research_request line of that request (and on no other event)', async () => {
    const r = await runScenario('b3-se16-area', { bodyExtras: { src: SRC } });
    expect(r.body.status).toBe('completed');
    const lines = questionLines(r);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l).toMatchObject(CLEAN);
    for (const l of r.logs.filter(l => l.event !== 'research_request')) for (const f of FIELDS) expect(f in l).toBe(false);
  }, SLOW);

  test('nothing sent: no source fields at all', async () => {
    const r = await runScenario('b3-se16-area');
    for (const l of questionLines(r)) for (const f of FIELDS) expect(f in l).toBe(false);
  }, SLOW);

  test('hostile or oversized values are dropped one by one, never logged as typed, and never break the answer', async () => {
    const r = await runScenario('b3-se16-area', { bodyExtras: { src: { source: 'facebook', medium: '<script>alert(1)</script>', campaign: 'x'.repeat(500), ref: 'a\nb"c' } } });
    expect(r.body.status).toBe('completed');
    for (const l of questionLines(r)) {
      expect(l.utm_source).toBe('facebook');
      for (const f of ['utm_medium', 'utm_campaign']) expect(f in l).toBe(false);
      expect('ref_host' in l).toBe(false);                 // a line break becomes a hyphen but the quote makes it unusable: dropped
    }
    expect(JSON.stringify(r.logs)).not.toContain('<script>');
  }, SLOW);

  test('the wrong shape (a string, an array, numbers) is ignored', async () => {
    for (const src of ['facebook', ['facebook'], 7, null, { source: 5 }]) {
      const r = await runScenario('b3-se16-area', { bodyExtras: { src } });
      expect(r.body.status).toBe('completed');
      for (const l of questionLines(r)) for (const f of FIELDS) expect(f in l).toBe(false);
    }
  }, SLOW);

  test('[flag platform.analytics on] the source is logged', async () => {
    const r = await runScenario('b3-se16-area', { env: { FEATURES: 'platform.analytics:on' }, bodyExtras: { src: SRC } });
    for (const l of questionLines(r)) expect(l).toMatchObject(CLEAN);
  }, SLOW);

  test('[flag platform.analytics off] the answer still works, and no source is logged', async () => {
    const r = await runScenario('b3-se16-area', { env: { FEATURES: 'platform.analytics:off' }, bodyExtras: { src: SRC } });
    expect(r.body.status).toBe('completed');
    for (const l of questionLines(r)) for (const f of FIELDS) expect(f in l).toBe(false);
  }, SLOW);

  test('the source does not leak into the next request (a warm Lambda instance is reused)', async () => {
    await runScenario('b3-se16-area', { bodyExtras: { src: SRC } });
    const next = await runScenario('b3-se16-area');
    for (const l of questionLines(next)) for (const f of FIELDS) expect(f in l).toBe(false);
  }, SLOW);
});

describe('source on analytics events', () => {
  const eventRequest = (body) => ({
    version: '2.0', rawPath: '/api/analytics/click', headers: {}, isBase64Encoded: false,
    requestContext: { http: { method: 'POST', path: '/api/analytics/click', sourceIp: '203.0.113.9' } },
    body: JSON.stringify(body),
  });
  async function send(body, features) {
    const saved = process.env.FEATURES;
    if (features === undefined) delete process.env.FEATURES; else process.env.FEATURES = features;
    const lines = []; const realLog = console.log;
    console.log = (l) => { try { lines.push(JSON.parse(l)); } catch { /* not a structured line */ } };
    try { await handler(eventRequest(body)); } finally { console.log = realLog; if (saved === undefined) delete process.env.FEATURES; else process.env.FEATURES = saved; }
    return lines.find(l => l.event === 'feedback');
  }

  test('a page_view carries the cleaned source on its log line', async () => {
    const l = await send({ event: 'page_view', src: SRC });
    expect(l).toMatchObject({ name: 'page_view', ...CLEAN });
  });
  test('an event with no source has none', async () => {
    const l = await send({ event: 'page_view' });
    expect(l.name).toBe('page_view');
    for (const f of FIELDS) expect(f in l).toBe(false);
  });
  test('hostile values are dropped from events too', async () => {
    const l = await send({ event: 'page_view', src: { source: 'a b', medium: '\n{"event":"fake"}', campaign: 'ok', ref: '${x}' } });
    expect(l).toMatchObject({ utm_source: 'a-b', utm_campaign: 'ok' });
    expect('utm_medium' in l).toBe(false);
    expect('ref_host' in l).toBe(false);
  });
  test('[flag platform.analytics off] analytics events are dropped, as before: nothing is logged', async () => {
    expect(await send({ event: 'page_view', src: SRC }, 'platform.analytics:off')).toBeUndefined();
  });
  test('feedback written in the form does not carry the source onto its record when analytics is off', async () => {
    const l = await send({ event: 'feedback_submit', branch: 'prompt_branch_1', text: 'The page is slow on my phone', src: SRC }, 'platform.analytics:off');
    expect(l).toMatchObject({ text: 'The page is slow on my phone' });
    for (const f of FIELDS) expect(f in l).toBe(false);
  });
});
