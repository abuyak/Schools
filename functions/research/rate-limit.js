/**
 * rate-limit.js — a daily limit on answers (feature platform.rate_limit).
 *
 * Each answer costs real money (about 1.5 to 5.5 US cents) and the Lambda address is public, so two counts are kept for the UTC day in a
 * small DynamoDB table: one per visitor and one for the whole site. A request over either limit gets a plain 429 before any government
 * lookup or model call. The visitor is a hash of the caller's IP address and the day, so no address is stored and a visitor cannot be
 * followed from one day to the next. Rows expire by themselves (DynamoDB time-to-live).
 *
 * It never blocks a visitor because of OUR failure: no table configured, the AWS library missing or a DynamoDB error all let the request
 * through (and say so in the log). The admin key is not limited. Settings (set by template.yaml): RATE_LIMIT_TABLE, RATE_LIMIT_PER_VISITOR
 * (default 10), RATE_LIMIT_PER_DAY (default 500).
 */
import { createHash } from 'crypto';

export const DEFAULT_PER_VISITOR = 10;
export const DEFAULT_PER_DAY = 500;

const positiveInt = (v, dflt) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : dflt; };

/** @returns {{table:string, perVisitor:number, perDay:number}|null} null unless a table is configured */
export function rateLimitConfig(env = process.env) {
  const table = String(env.RATE_LIMIT_TABLE ?? '').trim();
  return table ? { table, perVisitor: positiveInt(env.RATE_LIMIT_PER_VISITOR, DEFAULT_PER_VISITOR), perDay: positiveInt(env.RATE_LIMIT_PER_DAY, DEFAULT_PER_DAY) } : null;
}

export const dayOf = (now = new Date()) => now.toISOString().slice(0, 10);
/** An opaque key for one visitor on one day: the address itself is never stored. */
export const visitorKey = (ip, day) => `v#${day}#${createHash('sha256').update(`${day}|${ip}`).digest('hex').slice(0, 24)}`;
export const siteKey = (day) => `s#${day}`;

let testStore = null;
/** Tests hand in a fake store ({increment(key, ttlSeconds) -> Promise<number>}); null restores the real one. */
export function setRateLimitStore(store) { testStore = store; cachedStore = null; }

let cachedStore = null;
async function realStore(table) {
  if (testStore) return testStore;
  if (cachedStore?.table === table) return cachedStore.store;
  // The Lambda runtime provides the AWS SDK; it is not bundled, so the import is made only when a table is configured
  const { DynamoDBClient, UpdateItemCommand } = await import('@aws-sdk/client-dynamodb');
  const client = new DynamoDBClient({});
  const store = {
    async increment(key, ttl) {
      const r = await client.send(new UpdateItemCommand({
        TableName: table, Key: { k: { S: key } },
        UpdateExpression: 'SET #t = if_not_exists(#t, :ttl) ADD #n :one',
        ExpressionAttributeNames: { '#t': 'ttl', '#n': 'n' },
        ExpressionAttributeValues: { ':one': { N: '1' }, ':ttl': { N: String(ttl) } },
        ReturnValues: 'UPDATED_NEW',
      }));
      return Number(r.Attributes?.n?.N);
    },
  };
  cachedStore = { table, store };
  return store;
}

/**
 * Counts this request and says whether it may go on.
 * @param {{ip?:string|null, config:{table:string,perVisitor:number,perDay:number}, now?:Date}} o
 * @returns {Promise<{allowed:boolean, scope?:'visitor'|'site', limit?:number, used?:number, error?:string}>}  `used` = this visitor's count today (after this request)
 */
export async function checkLimits({ ip, config, now = new Date() }) {
  try {
    const store = await realStore(config.table);
    const day = dayOf(now);
    const ttl = Math.floor(now.getTime() / 1000) + 3 * 86400;
    let used;
    if (ip) {                                                   // no address (not behind the Function URL): only the site count applies
      used = await store.increment(visitorKey(ip, day), ttl);
      if (used > config.perVisitor) return { allowed: false, scope: 'visitor', limit: config.perVisitor, used };
    }
    const all = await store.increment(siteKey(day), ttl);
    if (all > config.perDay) return { allowed: false, scope: 'site', limit: config.perDay, used };
    return { allowed: true, used };
  } catch (err) {
    return { allowed: true, error: String(err?.message ?? err).slice(0, 120) };
  }
}

/** The words the visitor sees. */
export function limitMessage(scope, limit) {
  return scope === 'visitor'
    ? `You have used today's ${limit} answers. Please come back tomorrow.`
    : `The site has reached its daily limit of ${limit} answers. Please try again tomorrow.`;
}
