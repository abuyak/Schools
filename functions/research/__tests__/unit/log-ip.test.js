/** platform.log_ip: the visitor's internet address in the log lines for feedback (and questions). ON by default since 2026-12-08 (with the privacy notice). */
import { handler } from '../../index.js';
import { flagTest } from '../support/flag-test.js';

const IP = '203.0.113.7';
const IP6 = '2001:db8::1';
const feedbackEvent = (sourceIp) => ({
  version: '2.0', rawPath: '/api/feedback', headers: {}, isBase64Encoded: false,
  requestContext: { http: { method: 'POST', path: '/api/feedback', sourceIp } },
  body: JSON.stringify({ event: 'feedback_submit', branch: 'prompt_branch_1', text: 'The page is good but slow on my phone' }),
});

async function sendFeedback(sourceIp, features) {
  const saved = process.env.FEATURES;
  if (features === undefined) delete process.env.FEATURES; else process.env.FEATURES = features;
  const lines = [];
  const realLog = console.log;
  console.log = (l) => { try { lines.push(JSON.parse(l)); } catch { /* not a structured line */ } };
  try { await handler(feedbackEvent(sourceIp)); } finally { console.log = realLog; if (saved === undefined) delete process.env.FEATURES; else process.env.FEATURES = saved; }
  return lines;
}

describe('platform.log_ip: the address in the feedback log line', () => {
  flagTest('platform.log_ip', 'on', 'the feedback line carries the address (IPv4 and IPv6); other lines do not', async () => {
    for (const ip of [IP, IP6]) {
      const lines = await sendFeedback(ip, 'platform.log_ip:on');
      expect(lines.find(l => l.event === 'feedback')).toMatchObject({ ip, text: 'The page is good but slow on my phone' });
      expect(lines.filter(l => l.event !== 'feedback' && 'ip' in l)).toEqual([]);
    }
  });
  flagTest('platform.log_ip', 'on', 'something that is not an address is never logged (a caller cannot put text in the log through it)', async () => {
    for (const bad of ['not an ip', '<script>alert(1)</script>', '203.0.113.7\n{"event":"fake"}', '', undefined, 42]) {
      const lines = await sendFeedback(bad, 'platform.log_ip:on');
      expect(lines.find(l => l.event === 'feedback')).toBeDefined();
      expect(lines.some(l => 'ip' in l)).toBe(false);
      expect(lines.some(l => l.event === 'fake')).toBe(false);
    }
  });
  flagTest('platform.log_ip', 'off', 'switched off (FEATURES=platform.log_ip:off): no address anywhere in any log line', async () => {
    const lines = await sendFeedback(IP, 'platform.log_ip:off');
    expect(lines.find(l => l.event === 'feedback')).toBeDefined();
    expect(JSON.stringify(lines)).not.toContain(IP);
    expect(lines.some(l => 'ip' in l)).toBe(false);
  });
  test('it is ON by default (released with the privacy notice on 2026-12-08): with no setting at all, or "defaults", the address is logged', async () => {
    for (const features of [undefined, 'defaults']) {
      const lines = await sendFeedback(IP, features);
      expect(lines.find(l => l.event === 'feedback')).toMatchObject({ ip: IP });
    }
  });
});
