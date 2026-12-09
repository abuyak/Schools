/**
 * isi-lookup.js — the latest ISI inspection result for an independent school, from the bundled sources/isi-judgments.json
 * (built by scripts/build-isi-judgments.mjs). No network at request time.
 *
 * MATCHING is by POSTCODE, not by name: school names repeat across the country ("St Mary's School"), and a wrong match would put another
 * school's inspection result on the page. The postcode comes from the front of the ISI report itself and is compared with the school's
 * postcode on the government register. Where several ISI schools share a postcode (a prep and a senior school on one campus) the name must
 * share a distinctive word with the report's school, and a tie means no match: "—" is better than a guess.
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const SRC = join(dirname(fileURLToPath(import.meta.url)), 'sources');
let cache;
function load() {
  if (cache !== undefined) return cache;
  try {
    const judgments = JSON.parse(readFileSync(join(SRC, 'isi-judgments.json'), 'utf8'));
    const inst = JSON.parse(readFileSync(join(SRC, 'isi-institutions.json'), 'utf8'));
    const names = {};
    for (const [k, v] of Object.entries(inst.byName ?? {})) if (k.startsWith('_id:')) names[k.slice(4)] = v.nameHint ?? '';
    cache = { judgments, names };
  } catch { cache = null; }
  return cache;
}
/** Tests hand in their own data; undefined restores the bundled file. */
export function setIsiData(d) { cache = d; }

/**
 * Whether to print the link to ISI's report next to an ISI result. It was OFF for a few hours on 2026-12-09, when ISI's report host (reports.isi.net)
 * returned 404 for every report and its school pages 500, so each link led to an error page; it is ON again now that the reports load.
 * If it happens again, set it to false (the saved grade and date are still shown). The daily contract test (ISI, Caterham) warns
 * "ISI live reports unavailable" while they do not load.
 */
export const ISI_REPORT_LINKS = true;

export const normPostcode = (p) => String(p ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.+)(\d[A-Z]{2})$/, '$1 $2');
const STOP = new Set(['the', 'school', 'schools', 'college', 'academy', 'and', 'for', 'of', 'ltd', 'limited', 'independent', 'preparatory', 'prep', 'junior', 'senior', 'nursery', 'pre', 'day', 'girls', 'boys', 'london']);
const words = (s) => String(s ?? '').toLowerCase().replace(/[''`’]/g, '').split(/[^a-z0-9]+/).filter(w => w.length > 2 && !STOP.has(w));

/**
 * @param {{name:string, postcode:string, now?:number}} school  (GIAS name and postcode; now = for the "out of date" test)
 * @returns {{text:string, url:string, date:string|null, academic:string|null, personal:string|null, compliance:boolean}|null}
 */
export function isiFor({ name, postcode, now = Date.now() }, data = load()) {
  const ids = data?.judgments?.byPostcode?.[normPostcode(postcode)] ?? [];
  if (!ids.length) return null;
  const mine = new Set(words(name));
  const scored = ids.map(id => ({ id, overlap: words(data.names?.[id]).filter(w => mine.has(w)).length })).filter(c => c.overlap > 0);
  if (!scored.length) return null;
  scored.sort((a, b) => b.overlap - a.overlap);
  if (scored.length > 1 && scored[0].overlap === scored[1].overlap) return null;        // a tie: not sure which school it is
  const j = data.judgments.byId?.[scored[0].id];
  if (!j?.url) return null;
  return { ...j, text: isiText(j, now), stale: !j.compliance && isStale(j.date, now) };
}

const STALE_YEARS = 6;                       // the same rule as the state-school table: a grade over six years old is shown but marked out of date
const isStale = (date, now) => { const t = Date.parse(`1 ${date ?? ''}`); return Number.isFinite(t) && now - t > STALE_YEARS * 365.25 * 86400000; };

/** "ISI: Excellent (November 2021)", "ISI: academic Good, personal Excellent (April 2022)", or the compliance-only wording; "out of date" when the report is over six years old. */
export function isiText(j, now = Date.now()) {
  const when = j.date ? ` (${j.date}${isStale(j.date, now) ? ', out of date' : ''})` : '';
  if (j.compliance) return `ISI compliance inspection${when}, no graded judgment`;
  if (j.academic && j.personal) return j.academic === j.personal ? `ISI: ${j.academic}${when}` : `ISI: academic ${j.academic}, personal ${j.personal}${when}`;
  if (j.academic || j.personal) return `ISI: ${j.academic ?? j.personal}${when}`;
  return `ISI report${when}`;
}
