/**
 * record-ees-responses.mjs
 *
 * Saves the real EES API response for each reference school/data set to
 * __tests__/fixtures/ees/{KEY}-{urn}.json, so ees-school.test.js can check the
 * variable mapping offline. Run manually (needs network), then commit:
 *   node scripts/record-ees-responses.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { DATASETS } from './build-ees-map.mjs';
import { loadEesMap, eesQueryUrl, EES_EXTRA, EES_BASE } from '../ees-school.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '__tests__', 'fixtures', 'ees');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

fs.mkdirSync(OUT, { recursive: true });
const map = loadEesMap();
for (const cfg of DATASETS) {
  for (const urn of cfg.schools) {
    const res = await fetch(eesQueryUrl(map[cfg.key].dataSetId, urn), { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`${cfg.key} ${urn}: HTTP ${res.status}`);
    const body = await res.json();
    fs.writeFileSync(path.join(OUT, `${cfg.key}-${urn}.json`), JSON.stringify({ results: body.results }) + '\n');
    console.log(`${cfg.key}-${urn}: ${body.results.length} rows`);
  }
}

// ── KS4 local-authority lookup: record exactly what production requests ──────
// We wrap fetch, call the real getLAPerformanceKS4(), and save every response it saw, so the
// offline test replays genuine API output for the genuine request URLs.
{
  const { getLAPerformanceKS4 } = await import('../govuk.js');
  const { resetEesLookupCache } = await import('../ees-school.js');
  resetEesLookupCache();
  const realFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, opts) => {
    const res = await realFetch(url, opts);
    const copy = res.clone();
    try { seen.push({ url: String(url), body: await copy.json() }); } catch { /* ignore non-JSON */ }
    return res;
  };
  const result = await getLAPerformanceKS4('E10000030'); // Surrey
  globalThis.fetch = realFetch;
  const meta = seen.find(x => x.url.endsWith('/meta')).body;
  const slimMeta = { indicators: meta.indicators, filters: meta.filters, timePeriods: meta.timePeriods };  // drop 6k-school location list
  const queries = Object.fromEntries(seen.filter(x => x.url.includes('/query?')).map(x => [new URL(x.url).searchParams.get('timePeriods.in'), x.body]));
  fs.writeFileSync(path.join(OUT, 'KS4-LA-E10000030.json'), JSON.stringify({ meta: slimMeta, queries, result }) + '\n');
  console.log(`KS4-LA-E10000030: ${Object.keys(queries).length} years, ${Object.keys(result ?? {}).length} metrics`);
}

// ── School census and leavers' destinations: slim metadata + per-school query results ──────────
// Saved as EXTRA-{KEY}-meta.json ({indicators, filters}; the 2.6 MB location list is dropped) and
// EXTRA-{KEY}-{urn}.json ({results}). ees-extra.test.js decodes them exactly as production does.
const EXTRA_SCHOOLS = {
  CENSUS:    ['145217', '125427', '137648', '100065'],
  KS4_DEST:  ['145217', '102055', '125427'],
  DEST_1618: ['102055', '145005', '125427', '100065'],
};
for (const [key, urns] of Object.entries(EXTRA_SCHOOLS)) {
  const { dataSetId } = EES_EXTRA[key];
  const meta = await (await fetch(`${EES_BASE}/data-sets/${dataSetId}/meta`, { headers: { 'User-Agent': UA } })).json();
  fs.writeFileSync(path.join(OUT, `EXTRA-${key}-meta.json`), JSON.stringify({ indicators: meta.indicators, filters: meta.filters, timePeriods: meta.timePeriods }) + '\n');
  for (const urn of urns) {
    const res = await fetch(eesQueryUrl(dataSetId, urn), { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`${key} ${urn}: HTTP ${res.status}`);
    const body = await res.json();
    fs.writeFileSync(path.join(OUT, `EXTRA-${key}-${urn}.json`), JSON.stringify({ results: body.results }) + '\n');
    console.log(`EXTRA-${key}-${urn}: ${body.results.length} rows`);
  }
}
