/**
 * oxbridge.js: Oxford and Cambridge admissions for ONE school, from the per-school figures the two universities publish (bundled as
 * sources/oxbridge-by-school.json by scripts/build-oxbridge-index.mjs; Oxford cumulative 2006-2023, Cambridge 2020-2024).
 * Feedback ticket 2027-01-02 (owner): "Destinations - Oxbridge for KS4/KS5 schools: need to add a distinct section for Oxbridge and parse the
 * materials we have at hand for this specific school; also find public data on Oxbridge admissions by school online".
 *
 * Public sources behind the figures (interactive dashboards, no download API, so the figures are a yearly snapshot): Oxford
 * https://www.ox.ac.uk/adstats , Cambridge https://www.undergraduate.study.cam.ac.uk/apply/before/application-statistics . The DfE stopped
 * publishing Oxbridge destinations per school, so these are the only per-school figures.
 *
 * Honesty: the figures are CUMULATIVE over the years shown (not one year), counts under 3 are hidden by the universities so some totals are
 * ranges, and the school is matched by postcode and name (never by guess: no match, no figures).
 */
import { readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const FILE = join(dirname(fileURLToPath(import.meta.url)), 'sources', 'oxbridge-by-school.json');
let cache = null;
function load() {
  if (cache) return cache;
  try {
    const d = JSON.parse(readFileSync(FILE, 'utf8'));
    const byPostcode = new Map();
    for (const s of d.schools ?? []) { if (!byPostcode.has(s.p)) byPostcode.set(s.p, []); byPostcode.get(s.p).push(s); }
    cache = { byPostcode, generatedAt: d.generatedAt ?? null };
  } catch { cache = { byPostcode: new Map(), generatedAt: null }; }
  return cache;
}

export const OXFORD_SOURCE = 'https://www.ox.ac.uk/adstats';
export const CAMBRIDGE_SOURCE = 'https://www.undergraduate.study.cam.ac.uk/apply/before/application-statistics';

const pc = (p) => String(p ?? '').replace(/\s+/g, '').toUpperCase();
const STOP = new Set(['the', 'school', 'college', 'academy', 'and', 'of', 'for', 'sixth', 'form', 'high', 'grammar', 'ltd', 'trust']);
const tokens = (name) => new Set(String(name ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(t => t && !STOP.has(t)));
const sameName = (a, b) => {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let both = 0; for (const t of A) if (B.has(t)) both++;
  return both / new Set([...A, ...B]).size;
};

/**
 * The record for a school, or null. Matched on postcode, then on the name among the schools at that postcode (a college and a school can share one);
 * a lone school at the postcode must still share a name word with it. Low similarity is no match.
 * @param {{officialName?:string, postcode?:string}} identity
 */
export function findOxbridge(identity) {
  const list = load().byPostcode.get(pc(identity?.postcode));
  if (!list?.length || !identity?.officialName) return null;
  const scored = list.map(s => ({ s, score: sameName(identity.officialName, s.n) })).sort((a, b) => b.score - a.score);
  const best = scored[0];
  return best && best.score >= 0.5 ? best.s : null;
}

const spell = (r) => (r[0] === r[1] ? `${r[1]}` : `${r[0]}–${r[1]}`);
const years = (y) => (y ? (y[0] === y[1] ? `${y[0]}` : `${y[0]}–${y[1]}`) : '—');
const mid = (r) => (r[0] + r[1]) / 2;
const perYear = (o, y) => (y && y[2] ? Math.round(mid(o) / y[2]) : null);
const rate = (o, a) => (mid(a) > 0 ? Math.round((mid(o) / mid(a)) * 100) : null);
const hasAny = (s) => s && (s.a[1] > 0 || s.o[1] > 0);

/** Offers in the largest sense: a school with no offer at either university has nothing worth a section. */
export const hasOxbridgeOffers = (rec) => !!rec && (rec.ox.o[1] > 0 || rec.cam.o[1] > 0);

/** The table and the notes for the reader, as markdown (the body of the "Sixth form — Oxbridge admissions" area). */
export function renderOxbridge(rec) {
  const { ox, cam } = rec;
  const cell = (side, key) => (hasAny(side) ? spell(side[key]) : '—');
  const lines = [
    '| | Oxford | Cambridge |',
    '|---|---:|---:|',
    `| Applications from this school | ${cell(ox, 'a')} | ${cell(cam, 'a')} |`,
    `| Offers | ${cell(ox, 'o')} | ${cell(cam, 'o')} |`,
    `| Places taken up | ${cell(ox, 'c')} | ${cell(cam, 'c')} |`,
    `| Years covered | ${years(ox.y)} | ${years(cam.y)} |`,
  ];
  const facts = [];
  const oy = perYear(ox.o, ox.y), cy = perYear(cam.o, cam.y);
  if (oy != null && ox.o[1] > 0) facts.push(`about ${oy} Oxford offer${oy === 1 ? '' : 's'} a year`);
  if (cy != null && cam.o[1] > 0) facts.push(`about ${cy} Cambridge offer${cy === 1 ? '' : 's'} a year`);
  const orate = rate(ox.o, ox.a), crate = rate(cam.o, cam.a);
  const rates = [orate != null && ox.a[1] > 0 ? `${orate}% of Oxford applicants` : null, crate != null && cam.a[1] > 0 ? `${crate}% of Cambridge applicants` : null].filter(Boolean);
  if (facts.length) lines.push('', `That is ${facts.join(' and ')}${rates.length ? `; ${rates.join(' and ')} received an offer` : ''}.`);
  lines.push('', `_Totals across the years shown, not one year; the two universities' years differ. Counts under 3 are hidden by the universities, so some totals are ranges. Figures for students applying from this school, from [Oxford](${OXFORD_SOURCE}) and [Cambridge](${CAMBRIDGE_SOURCE}) admissions statistics._`);
  return lines.join('\n');
}

/** One line for the MODEL's data block (the reader sees the table; the model must not repeat it or search for other numbers). */
export function oxbridgeModelLine(rec) {
  const { ox, cam } = rec;
  const one = (name, s) => (hasAny(s) ? `${name} ${years(s.y)}: ${spell(s.a)} applications, ${spell(s.o)} offers, ${spell(s.c)} places taken up` : null);
  return `**Oxbridge (official admissions statistics, cumulative over the years shown, for students from this school):** ${[one('Oxford', ox), one('Cambridge', cam)].filter(Boolean).join('; ')}. These figures are already shown to the reader; do not repeat them, do not search for other Oxbridge numbers, and describe only what they show (a range means the university hides counts under 3).`;
}

/** The label of the area on the page (web/app.js draws every "::phase::" line in the academic body as a collapsible area). */
export const OXBRIDGE_AREA_LABEL = 'Sixth form — Oxbridge admissions';

/**
 * Adds the Oxbridge area at the end of the A3 Academic Performance section's body (in place). Returns true when added.
 * @param {{heading:string, body:string}[]} sections  the server-rendered Part A sections
 */
export function addOxbridgeArea(sections, rec) {
  if (!rec || !hasOxbridgeOffers(rec)) return false;
  const a3 = (sections ?? []).find(s => /^A3\.\s*Academic Performance\s*$/i.test(s?.heading ?? ''));
  if (!a3) return false;
  a3.body = `${String(a3.body ?? '').replace(/\s+$/, '')}\n\n::phase:: ${OXBRIDGE_AREA_LABEL}\n\n${renderOxbridge(rec)}`;
  return true;
}
