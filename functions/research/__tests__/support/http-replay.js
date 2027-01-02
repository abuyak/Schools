/**
 * Record / replay of HTTP traffic for acceptance tests (the government sources, seam 3).
 *
 * A "cassette" is a manifest (fixtures/http/<scenario>.json) listing every request a whole handler run made
 * to a government host — method, url, status, content type and a pointer to the body — plus bodies stored once
 * each, gzipped and content-addressed (fixtures/http/blobs/<sha1>.gz) so big shared files (the ONS income CSV,
 * 700 KB) cost one copy across all scenarios.
 *
 *   record: government traffic goes to the real network and is saved; the model is faked
 *   replay: nothing reaches the network; any request the cassette does not contain is recorded as `unmatched`
 *           and answered 404, so a test can fail when the code starts calling something new
 *
 * `stubs` answer a whole host without storing each request (HM Land Registry is queried ~300 times per
 * request and answers 403 to every non-UK address, so it is stubbed as 403 and price data is not covered).
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { createHash } from 'crypto';
import { gzipSync, gunzipSync } from 'zlib';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const HTTP_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'http');
const BLOBS = join(HTTP_DIR, 'blobs');

// The Find and compare attendance page (attendance.js) is not in the recorded cassettes: Redriff (137648) gets the saved real page, every other school "no attendance figure".
const ATTENDANCE_REDRIFF = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'attendance-137648.html'), 'utf8');
export const DEFAULT_STUBS = [
  { host: 'landregistry.data.gov.uk', status: 403, type: 'text/html', body: '403 Forbidden' },
  { host: 'find-compare-schools-colleges.service.gov.uk', match: '/school/137648/', status: 200, type: 'text/html', body: ATTENDANCE_REDRIFF },
  { host: 'find-compare-schools-colleges.service.gov.uk', status: 404, type: 'text/html', body: 'not found' },
];
const isModel = (url) => /\/responses(\?|$)/.test(url);
const keyOf = (method, url) => `${method} ${url}`;

export function loadCassette(name) {
  const manifest = JSON.parse(readFileSync(join(HTTP_DIR, `${name}.json`), 'utf8'));
  const byKey = new Map();
  for (const e of manifest.entries) {
    const k = keyOf(e.method, e.url);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(e);
  }
  return { manifest, byKey };
}

/**
 * @param {object} opts
 * @param {'replay'|'record'} opts.mode
 * @param {string} opts.name          cassette name
 * @param {(payload:object, url:string, init:object)=>Response|Promise<Response>} opts.model  answers calls to /responses
 * @param {object[]} [opts.stubs]   each {host, status, type, body, match?}; `match` (a substring of the URL) limits it to some requests on that host
 * @param {(entry)=>object|null} [opts.override]  replay only: replace a recorded response (failure-mode tests)
 */
export function installHttp({ mode, name, model, stubs = DEFAULT_STUBS, override }) {
  const realFetch = globalThis.fetch;
  const unmatched = [], modelCalls = [], recorded = [];
  const requested = [];      // every URL asked for (model, stubbed, replayed or recorded), so a test can prove a lookup was NOT made
  const cassette = mode === 'replay' ? loadCassette(name) : null;
  const used = new Map();

  globalThis.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = (init.method ?? 'GET').toUpperCase();
    requested.push(`${method} ${url}`);

    if (isModel(url)) {
      const payload = init.body ? JSON.parse(init.body) : {};
      modelCalls.push({ url, payload });
      return model(payload, url, init);
    }

    const host = new URL(url).host;
    const stub = stubs.find(s => host.includes(s.host) && (!s.match || url.includes(s.match)));       // `match` narrows a stub to one kind of request on a host the cassette also covers
    if (stub) return new Response(stub.body ?? '', { status: stub.status, headers: { 'content-type': stub.type ?? 'text/plain' } });

    if (mode === 'replay') {
      const list = cassette.byKey.get(keyOf(method, url));
      if (!list) { unmatched.push(keyOf(method, url)); return new Response('not recorded', { status: 404 }); }
      const i = used.get(keyOf(method, url)) ?? 0;
      used.set(keyOf(method, url), i + 1);
      let e = list[Math.min(i, list.length - 1)];
      e = override?.(e) ?? e;
      if (e.error) throw new TypeError(e.error);          // a request that failed when recorded fails the same way
      const body = e.blob ? gunzipSync(readFileSync(join(BLOBS, `${e.blob}.gz`))) : Buffer.alloc(0);
      const headers = { 'content-type': e.type || 'application/octet-stream' };
      if (e.location) headers.location = e.location;
      return new Response([301, 302, 303, 307, 308, 204, 304].includes(e.status) ? null : body, { status: e.status, headers });
    }

    // record
    let res;
    try { res = await realFetch(input, { ...init, redirect: init.redirect }); }
    catch (e) { recorded.push({ method, url, error: String(e?.message ?? e), bytes: 0 }); throw e; }   // record failures too
    const copy = res.clone();
    const buf = Buffer.from(await copy.arrayBuffer());
    const sha = createHash('sha1').update(buf).digest('hex');
    mkdirSync(BLOBS, { recursive: true });
    if (buf.length && !existsSync(join(BLOBS, `${sha}.gz`))) writeFileSync(join(BLOBS, `${sha}.gz`), gzipSync(buf, { level: 9 }));
    recorded.push({ method, url, status: res.status, type: (res.headers.get('content-type') ?? '').split(';')[0], location: res.headers.get('location') ?? undefined, blob: buf.length ? sha : undefined, bytes: buf.length });
    return res;
  };

  return {
    unmatched, modelCalls, recorded, requested,
    restore: () => { globalThis.fetch = realFetch; },
    save: (meta = {}, { merge = false } = {}) => {
      mkdirSync(HTTP_DIR, { recursive: true });
      const file = join(HTTP_DIR, `${name}.json`);
      if (merge && existsSync(file)) {
        // Append only requests the cassette does not have yet; everything already recorded is left untouched.
        const old = JSON.parse(readFileSync(file, 'utf8'));
        const have = new Set(old.entries.map(e => keyOf(e.method, e.url)));
        const added = recorded.filter(r => !have.has(keyOf(r.method, r.url)) && !r.error);
        writeFileSync(file, JSON.stringify({ meta: old.meta, entries: [...old.entries, ...added] }, null, 0) + '\n');
        return added;
      }
      writeFileSync(file, JSON.stringify({ meta: { recordedAt: new Date().toISOString(), ...meta }, entries: recorded }, null, 0) + '\n');
      return recorded;
    },
  };
}
