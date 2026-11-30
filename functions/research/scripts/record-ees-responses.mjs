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
import { loadEesMap, eesQueryUrl } from '../ees-school.js';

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
