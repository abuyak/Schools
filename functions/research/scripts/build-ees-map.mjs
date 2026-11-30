/**
 * build-ees-map.mjs
 *
 * Builds sources/ees-school-map.json: a mapping from the OLD DfE
 * "download-school-data" CSV variable names (ATT8SCR, TPUP, ...) to indicators
 * in the school-level data sets of the DfE Explore Education Statistics (EES) API.
 *
 * The old compare-school-performance.service.gov.uk CSV endpoint was retired
 * (it now 301-redirects to gov.uk/find-compare-schools-colleges). The renderers in
 * govuk.js still read the old variable names, so the adapter in ees-school.js
 * re-creates the old shape from EES data using this map.
 *
 * HOW THE MAP IS DERIVED (it is verified, not guessed):
 *   For each reference school we have a captured fixture of the old CSV values
 *   (__tests__/fixtures/{urn}.json). We query the new data set for the same school
 *   and period and look for the (indicator, filter-combination) whose value equals
 *   each old variable's value. A mapping is kept only if it matches in EVERY
 *   reference school and is unambiguous. Trivial values (0, 1, 100) are ignored
 *   because they match too many things.
 *
 * Run manually (needs network; hits the public EES API only):
 *   node scripts/build-ees-map.mjs
 * Not run in CI. Re-run when DfE publishes a new year or the fixtures change.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const BASE = 'https://api.education.gov.uk/statistics/v1';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

// One entry per old CSV namespace we can rebuild.
// `pubId` prefix + `title` identify the school-level data set; `period` is the
// academic year that corresponds to the old *_25 namespaces (2024/25).
export const DATASETS = [
  {
    key: 'KS4', namespace: 'KS4_25', period: '2024/2025',
    pubId: 'c8756008', title: 'Performance tables schools data',
    schools: ['125427', '100065', '145217', '102055'],
  },
  {
    key: 'KS5', namespace: 'KS5_25', period: '2024/2025',
    pubId: '3f3a66ec', title: 'Schools and colleges - performance',
    schools: ['125427', '100065', '102055', '145005'],
  },
  {
    key: 'KS2', namespace: 'KS2_25', period: '2024/2025',
    pubId: '8b7474f9', title: 'Key stage 2 institutional level  - Schools (performance)',
    schools: ['125068', '137648'],
  },
];

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

async function findDataSet(pubPrefix, title) {
  const pubs = [];
  for (let page = 1; ; page++) {
    const d = await getJson(`${BASE}/publications?pageSize=40&page=${page}`);
    pubs.push(...d.results);
    if (page >= d.paging.totalPages) break;
  }
  const pub = pubs.find(p => p.id.startsWith(pubPrefix));
  if (!pub) throw new Error(`publication ${pubPrefix} not found`);
  const sets = await getJson(`${BASE}/publications/${pub.id}/data-sets?pageSize=20`);
  const norm = s => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const ds = sets.results.find(s => norm(s.title) === norm(title));
  if (!ds) throw new Error(`data set "${title}" not found in ${pub.title}`);
  return ds;
}

/**
 * The old CSV stored values as TEXT ("75.0%", "17.6", "9"), and downstream code relies on that
 * text (e.g. suppressing the literal "0.0%"). The API returns bare numbers ("75"). So we record,
 * per variable, how the old text looked:
 *   u: '%'  every old string ended in %
 *   dp: n   every old string had exactly n decimals (otherwise omitted → shortest form, e.g. 17.6, 9)
 */
function textFormat(strings = []) {
  const m = strings.map(x => /^-?\d+(?:\.(\d+))?(%)?$/.exec(x.trim())).filter(Boolean);
  if (!m.length || m.length !== strings.length) return {};
  const out = {};
  if (m.every(x => x[2])) out.u = '%';
  const dps = new Set(m.map(x => (x[1] ?? '').length));
  if (dps.size === 1) out.dp = [...dps][0];
  return out;
}

const num = (x) => {
  const n = Number(String(x ?? '').replace('%', '').trim());
  return String(x ?? '').trim() === '' || Number.isNaN(n) ? null : Math.round(n * 1e4) / 1e4;
};

async function buildOne(cfg) {
  const ds = await findDataSet(cfg.pubId, cfg.title);
  const meta = await getJson(`${BASE}/data-sets/${ds.id}/meta`);
  const ind = Object.fromEntries(meta.indicators.map(i => [i.id, i]));
  const periods = meta.timePeriods.map(t => t.period).sort();
  const prevPeriod = periods[periods.indexOf(cfg.period) - 1] ?? null;
  const filt = {};
  for (const f of meta.filters) for (const o of f.options) filt[o.id] = [f.label, o.label];

  let candidates = null;           // oldVar -> Set of "column|{filters}" keys
  const oldDesc = {};
  const oldStrings = {};           // oldVar -> every old CSV string seen (to learn its text format)
  const tested = new Set();

  for (const urn of cfg.schools) {
    const fixture = JSON.parse(fs.readFileSync(path.join(ROOT, '__tests__', 'fixtures', `${urn}.json`), 'utf8'));
    const old = fixture.performance?.[cfg.namespace];
    if (!old) { console.warn(`  ${cfg.key}: fixture ${urn} has no ${cfg.namespace}; skipped`); continue; }

    const q = new URLSearchParams({ 'geographicLevels.eq': 'SCH', 'locations.in': `SCH|urn|${urn}`, pageSize: '1000' });
    // p = 0 is the current year (old *_25 variables); p = -1 is the year before it
    // (old *_PREV / *_24 variables).
    const pIndex = (period) => (period === cfg.period ? 0 : period === prevPeriod ? -1 : null);
    const rows = (await getJson(`${BASE}/data-sets/${ds.id}/query?${q}`)).results
      .filter(r => pIndex(r.timePeriod.period) !== null);
    if (!rows.some(r => r.timePeriod.period === cfg.period)) { console.warn(`  ${cfg.key}: no ${cfg.period} rows for ${urn}`); continue; }

    const byValue = new Map();
    for (const r of rows) {
      const p = pIndex(r.timePeriod.period);
      // Canonical key order: the API returns filters in arbitrary order, and the same combination
      // serialised two ways would silently fail to match across schools (non-deterministic map).
      const f = Object.fromEntries(
        Object.values(r.filters).map(id => filt[id]).filter(([, o]) => o !== 'Total').sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      );
      for (const [id, v] of Object.entries(r.values)) {
        const n = num(v); if (n === null) continue;
        const key = JSON.stringify({ c: ind[id].column, f, p });
        if (!byValue.has(n)) byValue.set(n, new Set());
        byValue.get(n).add(key);
      }
    }

    if (!candidates) candidates = new Map();
    for (const row of old) {
      oldDesc[row.variable] = row.description;
      (oldStrings[row.variable] ??= []).push(String(row.value));
      const n = num(row.value);
      if (n === null || [0, 1, 100].includes(n)) continue;
      const hits = byValue.get(n) ?? new Set();
      tested.add(row.variable);
      const prev = candidates.get(row.variable);
      candidates.set(row.variable, prev ? new Set([...prev].filter(k => hits.has(k))) : new Set(hits));
    }
  }

  const vars = {}, ambiguous = [], unmatched = [];
  for (const v of tested) {
    const set = candidates.get(v) ?? new Set();
    // If several candidates remain, prefer the simplest: fewest non-Total filters
    // (a figure that is identical under "Total" and under a subgroup for every test
    // school is almost always the Total). Still ambiguous if the best two tie.
    const parsed = [...set].map(k => JSON.parse(k)).sort((a, b) => Object.keys(a.f).length - Object.keys(b.f).length);
    const best = parsed[0];
    const unique = parsed.length === 1 || (parsed.length > 1 && Object.keys(parsed[0].f).length < Object.keys(parsed[1].f).length);
    if (parsed.length && unique) {
      vars[v] = { c: best.c, ...(Object.keys(best.f).length ? { f: best.f } : {}), ...(best.p ? { p: best.p } : {}),
                  ...textFormat(oldStrings[v]), d: oldDesc[v] };
    } else if (parsed.length) ambiguous.push(v);
    else unmatched.push(v);
  }
  console.log(`  ${cfg.key}: ${Object.keys(vars).length} mapped, ${ambiguous.length} ambiguous, ${unmatched.length} unmatched (of ${tested.size} tested)`);
  // IDs the API uses in query results, so the Lambda needs no metadata call per request.
  const indIds = Object.fromEntries(meta.indicators.map(i => [i.column, i.id]));
  return { dataSetId: ds.id, dataSetTitle: ds.title, period: cfg.period, periods, namespace: cfg.namespace,
           indicatorIds: indIds, filterOptions: filt, vars, ambiguous, unmatched };
}

async function main() {
  const out = { _generated: new Date().toISOString(), _note: 'Generated by scripts/build-ees-map.mjs. Do not edit by hand.', datasets: {} };
  for (const cfg of DATASETS) {
    console.log(`Building ${cfg.key} ...`);
    out.datasets[cfg.key] = await buildOne(cfg);
  }
  const dest = path.join(ROOT, 'sources', 'ees-school-map.json');
  fs.writeFileSync(dest, JSON.stringify(out, null, 1) + '\n');
  console.log(`Wrote ${dest} (${(fs.statSync(dest).size / 1024).toFixed(0)} KB)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e); process.exit(1); });
