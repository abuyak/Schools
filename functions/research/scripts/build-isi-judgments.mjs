/**
 * build-isi-judgments.mjs — reads the latest ISI report of every school in the bundled ISI index and records its headline judgment,
 * so the Branch 3 area table can show an independent school's inspection result with no network call at request time.
 *
 *   node scripts/build-isi-judgments.mjs            # all (about 1,150 reports, 5-10 minutes)
 *   node scripts/build-isi-judgments.mjs --limit 20 # a quick trial
 *
 * Output: sources/isi-judgments.json
 *   byId:       isiId -> { date, framework, academic, personal, compliance, url, postcode }
 *   byPostcode: "NW3 6XH" -> [isiId, ...]       (the school's own postcode, from the front of its report: the safe way to match a GIAS school)
 * Refresh once a term, after scripts/build-isi-index.mjs.
 */
import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { fetchAndParseISIPdf } from '../independent.js';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, '..', 'sources');
const limitArg = process.argv.indexOf('--limit');
const limit = limitArg > -1 ? Number(process.argv[limitArg + 1]) : Infinity;
const index = JSON.parse(readFileSync(join(SRC, 'isi-institutions.json'), 'utf8'));

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "20211123" -> "November 2021" */
const monthYear = (d) => (/^\d{8}$/.test(d ?? '') ? `${MONTHS[Number(d.slice(4, 6)) - 1]} ${d.slice(0, 4)}` : null);

const entries = Object.entries(index.byName).filter(([k, v]) => k.startsWith('_id:') && (v.eqiUrl || v.rouUrl)).map(([k, v]) => ({ id: k.slice(4), ...v })).slice(0, limit);
console.log(`${entries.length} institutions with a report`);

const byId = {}; const byPostcode = {}; let done = 0, failed = 0;
async function one(e) {
  const url = e.eqiUrl ?? e.rouUrl;
  const date = monthYear(e.eqiUrl ? e.eqiDate : e.rouDate);
  let parsed = null;
  for (let attempt = 0; attempt < 2 && !parsed; attempt++) parsed = await fetchAndParseISIPdf(url).catch(() => null);
  if (!parsed) { failed++; byId[e.id] = { date, url, compliance: !e.eqiUrl, framework: null, academic: null, personal: null, postcode: null }; return; }
  byId[e.id] = {
    date, url, compliance: !!parsed.isComplianceOnly,
    framework: parsed.framework ?? null,
    academic: parsed.academicJudgment ?? null, personal: parsed.personalJudgment ?? null,
    postcode: parsed.postcode ?? null,
  };
  if (parsed.postcode) (byPostcode[parsed.postcode] ??= []).push(e.id);
}
let next = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (next < entries.length) {
    const e = entries[next++];
    await one(e);
    if (++done % 50 === 0) console.log(`  ${done}/${entries.length} (failed ${failed})`);
  }
}));

const graded = Object.values(byId).filter(v => v.academic).length;
const withPostcode = Object.values(byId).filter(v => v.postcode).length;
writeFileSync(join(SRC, 'isi-judgments.json'), JSON.stringify({ _meta: { built: new Date().toISOString(), institutions: entries.length, graded, withPostcode, failed, note: 'Latest ISI report per school; see scripts/build-isi-judgments.mjs' }, byId, byPostcode }));
console.log(`wrote sources/isi-judgments.json: ${entries.length} institutions, ${graded} with a graded judgment, ${withPostcode} with a postcode, ${failed} failed`);
