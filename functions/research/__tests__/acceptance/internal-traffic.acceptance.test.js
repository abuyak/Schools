/** ACCEPTANCE: a request from one of our addresses, or tagged utm_source=internal, is marked `internal: true` on its log lines; nobody else is. */
import { runScenario } from '../support/run-scenario.js';
import { handler } from '../../index.js';

const SLOW = 120_000;
const marks = (r) => r.logs.filter(l => l.event === 'research_request').map(l => l.internal === true);

describe('internal traffic is marked in the log', () => {
  test('a request from an address on INTERNAL_IPS is marked, and the address itself is not logged by the mark (platform.log_ip decides that)', async () => {
    const r = await runScenario('b1-redriff-primary', { env: { INTERNAL_IPS: '203.0.113.7,198.51.100.9', FEATURES: 'platform.log_ip:off' }, sourceIp: '203.0.113.7' });
    expect(marks(r).length).toBeGreaterThan(0);
    expect(marks(r).every(Boolean)).toBe(true);
    expect(JSON.stringify(r.logs)).not.toContain('203.0.113.7');
  }, SLOW);

  test('a request from another address is not marked', async () => {
    const r = await runScenario('b1-redriff-primary', { env: { INTERNAL_IPS: '203.0.113.7' }, sourceIp: '192.0.2.55' });
    expect(marks(r).every(m => m === false)).toBe(true);
  }, SLOW);

  test('utm_source=internal marks a question from any address (even with analytics off, where the source itself is not logged)', async () => {
    const tagged = await runScenario('b1-redriff-primary', { env: { INTERNAL_IPS: undefined }, sourceIp: '192.0.2.55', bodyExtras: { src: { source: 'internal' } } });
    expect(marks(tagged).every(Boolean)).toBe(true);
    const noAnalytics = await runScenario('b1-redriff-primary', { env: { FEATURES: 'platform.analytics:off' }, sourceIp: '192.0.2.55', bodyExtras: { src: { source: 'internal' } } });
    expect(marks(noAnalytics).every(Boolean)).toBe(true);
    expect(noAnalytics.logs.some(l => l.utm_source)).toBe(false);
    const google = await runScenario('b1-redriff-primary', { env: { INTERNAL_IPS: undefined }, sourceIp: '192.0.2.55', bodyExtras: { src: { source: 'google' } } });
    expect(marks(google).every(m => m === false)).toBe(true);
  }, SLOW);

  test('the mark does not leak into the next request (a module variable is reset for every request)', async () => {
    await runScenario('b1-redriff-primary', { env: { INTERNAL_IPS: '203.0.113.7' }, sourceIp: '203.0.113.7' });
    const next = await runScenario('b1-redriff-primary', { env: { INTERNAL_IPS: '203.0.113.7' }, sourceIp: '192.0.2.55' });
    expect(marks(next).every(m => m === false)).toBe(true);
  }, SLOW);
});

describe('analytics events from our own browser', () => {
  const eventFrom = (ip, body) => ({ version: '2.0', rawPath: '/api/analytics/click', headers: {}, isBase64Encoded: false, requestContext: { http: { method: 'POST', path: '/api/analytics/click', sourceIp: ip } }, body: JSON.stringify(body) });
  async function line(ip, body, ips) {
    const saved = process.env.INTERNAL_IPS;
    if (ips === undefined) delete process.env.INTERNAL_IPS; else process.env.INTERNAL_IPS = ips;
    const lines = []; const realLog = console.log;
    console.log = (l) => { try { lines.push(JSON.parse(l)); } catch { /* not a structured line */ } };
    try { await handler(eventFrom(ip, body)); } finally { console.log = realLog; if (saved === undefined) delete process.env.INTERNAL_IPS; else process.env.INTERNAL_IPS = saved; }
    return lines.find(l => l.event === 'feedback');
  }
  test('a page_view from our address, or tagged utm_source=internal, is marked; a visitor\'s is not', async () => {
    expect((await line('203.0.113.7', { event: 'page_view' }, '203.0.113.7')).internal).toBe(true);
    expect((await line('192.0.2.55', { event: 'page_view', src: { source: 'internal' } })).internal).toBe(true);
    expect((await line('192.0.2.55', { event: 'page_view', src: { source: 'google' } }, '203.0.113.7')).internal).toBeUndefined();
    expect((await line('192.0.2.55', { event: 'page_view' }, '203.0.113.7')).internal).toBeUndefined();
  });
});

