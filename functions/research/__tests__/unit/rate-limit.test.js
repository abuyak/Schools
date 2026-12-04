// The daily limit on answers (rate-limit.js): two counts per UTC day, a plain refusal over either, and never a block caused by our own failure.
import { rateLimitConfig, checkLimits, setRateLimitStore, visitorKey, siteKey, dayOf, limitMessage, DEFAULT_PER_VISITOR, DEFAULT_PER_DAY } from '../../rate-limit.js';

/** an in-memory stand-in for the DynamoDB table */
const memoryStore = () => { const rows = new Map(); return { rows, async increment(key, ttl) { const n = (rows.get(key)?.n ?? 0) + 1; rows.set(key, { n, ttl }); return n; } }; };
const CFG = { table: 'T', perVisitor: 3, perDay: 5 };
const NOW = new Date('2026-12-04T10:00:00Z');
afterEach(() => setRateLimitStore(null));

describe('rateLimitConfig', () => {
  test('no table means no limiting; the limits default to 10 a visitor and 500 a day and ignore nonsense', () => {
    expect(rateLimitConfig({})).toBeNull();
    expect(rateLimitConfig({ RATE_LIMIT_TABLE: '  ' })).toBeNull();
    expect(rateLimitConfig({ RATE_LIMIT_TABLE: 'T' })).toEqual({ table: 'T', perVisitor: DEFAULT_PER_VISITOR, perDay: DEFAULT_PER_DAY });
    expect(rateLimitConfig({ RATE_LIMIT_TABLE: 'T', RATE_LIMIT_PER_VISITOR: '4', RATE_LIMIT_PER_DAY: '50' })).toMatchObject({ perVisitor: 4, perDay: 50 });
    expect(rateLimitConfig({ RATE_LIMIT_TABLE: 'T', RATE_LIMIT_PER_VISITOR: 'abc', RATE_LIMIT_PER_DAY: '0' })).toMatchObject({ perVisitor: 10, perDay: 500 });
  });
});

describe('keys: no address is ever stored', () => {
  test('a visitor key is a hash that changes with the day and does not contain the address', () => {
    const a = visitorKey('203.0.113.7', '2026-12-04');
    expect(a).toMatch(/^v#2026-12-04#[0-9a-f]{24}$/);
    expect(a).not.toContain('203.0.113.7');
    expect(a).toBe(visitorKey('203.0.113.7', '2026-12-04'));
    expect(a).not.toBe(visitorKey('203.0.113.8', '2026-12-04'));
    expect(a.split('#')[2]).not.toBe(visitorKey('203.0.113.7', '2026-12-05').split('#')[2]);   // not followable across days
    expect(siteKey('2026-12-04')).toBe('s#2026-12-04');
  });
});

describe('checkLimits', () => {
  test('a visitor gets the limit, then a refusal that names the visitor limit', async () => {
    setRateLimitStore(memoryStore());
    for (let i = 0; i < 3; i++) expect(await checkLimits({ ip: '1.1.1.1', config: CFG, now: NOW })).toEqual({ allowed: true, used: i + 1 });
    expect(await checkLimits({ ip: '1.1.1.1', config: CFG, now: NOW })).toEqual({ allowed: false, scope: 'visitor', limit: 3, used: 4 });
    expect((await checkLimits({ ip: '2.2.2.2', config: CFG, now: NOW })).allowed).toBe(true);     // someone else is not affected
  });

  test('the whole site has a limit too', async () => {
    setRateLimitStore(memoryStore());
    for (const ip of ['a', 'b', 'c', 'd', 'e']) expect((await checkLimits({ ip, config: CFG, now: NOW })).allowed).toBe(true);
    expect(await checkLimits({ ip: 'f', config: CFG, now: NOW })).toEqual({ allowed: false, scope: 'site', limit: 5, used: 1 });
  });

  test('a visitor over their own limit does not use up the site count', async () => {
    const store = memoryStore(); setRateLimitStore(store);
    for (let i = 0; i < 6; i++) await checkLimits({ ip: '1.1.1.1', config: CFG, now: NOW });
    expect(store.rows.get(siteKey(dayOf(NOW))).n).toBe(3);                                         // only the 3 allowed ones
  });

  test('a new UTC day starts again, and rows get an expiry', async () => {
    const store = memoryStore(); setRateLimitStore(store);
    for (let i = 0; i < 4; i++) await checkLimits({ ip: '1.1.1.1', config: CFG, now: NOW });
    expect((await checkLimits({ ip: '1.1.1.1', config: CFG, now: new Date('2026-12-05T00:00:01Z') })).allowed).toBe(true);
    expect(store.rows.get(siteKey('2026-12-04')).ttl).toBeGreaterThan(Math.floor(NOW.getTime() / 1000));
  });

  test('no address (not behind the Function URL): only the site count applies', async () => {
    const store = memoryStore(); setRateLimitStore(store);
    for (let i = 0; i < 5; i++) expect((await checkLimits({ ip: null, config: CFG, now: NOW })).allowed).toBe(true);
    expect([...store.rows.keys()]).toEqual([siteKey('2026-12-04')]);
  });

  test('a failing counter lets the request through and says why', async () => {
    setRateLimitStore({ increment: async () => { throw new Error('ProvisionedThroughputExceeded'); } });
    expect(await checkLimits({ ip: '1.1.1.1', config: CFG, now: NOW })).toEqual({ allowed: true, error: 'ProvisionedThroughputExceeded' });
  });
});

describe('limitMessage', () => {
  test('plain words for the visitor, with the number', () => {
    expect(limitMessage('visitor', 10)).toBe("You have used today's 10 answers. Please come back tomorrow.");
    expect(limitMessage('site', 500)).toBe('The site has reached its daily limit of 500 answers. Please try again tomorrow.');
  });
});
