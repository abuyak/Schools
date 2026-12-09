/**
 * area-schools.js — Branch 3 "what are the schools like near here": a sorted, scored table made by code.
 *
 * Why this exists: the Branch 3 list used to be every school in the same POSTCODE DISTRICT, with no quality data,
 * so schools just across a district border vanished and there was nothing to rank by. Now:
 *
 *   1. Candidates = every open school within a mile in a straight line (any district).
 *   2. A free walking-route service gives the REAL walking distance for all of them in one request, because a
 *      straight line ignores rivers, railways and tunnels (St Peter's London Docks: 0.85 mi as the crow flies,
 *      1.76 mi / 40 min on foot). A walk much longer than the line is flagged.
 *   3. One row per school: phase and ages, walk, Ofsted grade, headline results, an overall band. Fixed, published
 *      criteria (see CRITERIA_TEXT); independent, special and nursery schools are listed but not scored.
 *   4. One table, sorted so no school type is lost: primary, secondary, ALL-THROUGH, sixth form, then special,
 *      independent, nursery; nearest walk first inside each.
 *
 * Every external call is injected (`deps`), so the whole thing is testable offline against recorded traffic.
 */

import { eesQueryUrl, buildNamespace, loadEesMap } from './ees-school.js';
import { splitRunOnLabels } from './format-fixes.js';
import { ISI_REPORT_LINKS } from './isi-lookup.js';

export const RADIUS_MILES = 1;
/** When a phase has no state school within RADIUS_MILES, the nearest ones are looked for this far out (straight-line distance; they need a bus or a bike). */
export const FURTHER_MILES = 3;
export const FURTHER_MAX = 5;                 // at most this many are listed and rated, nearest first
export const WALK_URL = 'https://routing.openstreetmap.de/routed-foot/table/v1/driving';

// ── Fixed criteria ───────────────────────────────────────────────────────────────────────────────────────────────
export const BANDS = ['weak', 'mixed', 'good', 'strong'];
/** Which schools get bands in the table: the state schools, and independent schools (whose depth/access/evidence do not feed the area assessment). */
export const isBanded = (r) => !!(GROUPS[r.group]?.scored || GROUPS[r.group]?.banded);           // index = score 0..3
const OFSTED_BAND = { outstanding: 'strong', good: 'good', 'requires improvement': 'mixed', inadequate: 'weak' };

/** Primary results: % meeting the expected standard in reading, writing and maths, in points vs the national figure. */
export function bandPrimaryResults(rwmPct, national) {
  if (rwmPct == null || national == null) return null;
  const d = rwmPct - national;
  return d >= 10 ? 'strong' : d >= 0 ? 'good' : d >= -10 ? 'mixed' : 'weak';
}
/** Sixth-form results: the A-level average points per entry (A* = 60 ... E = 10) vs England; five points is half a grade. */
export function bandAlevelResults(pts, national) {
  if (pts == null || national == null) return null;
  const d = pts - national;
  return d >= 5 ? 'strong' : d >= 0 ? 'good' : d >= -5 ? 'mixed' : 'weak';
}
/** ISI's four judgments on the same four bands (its scale is not Ofsted's: about three in four ISI schools are Excellent, which the table says). */
const ISI_BAND = { excellent: 'strong', good: 'good', sound: 'mixed', unsatisfactory: 'weak' };
export const bandIsi = (j) => ISI_BAND[String(j ?? '').trim().toLowerCase()] ?? null;
/** Secondary results: Attainment 8 vs the national average (Progress 8 is not published for recent cohorts). */
export function bandSecondaryResults(att8, national) {
  if (att8 == null || national == null) return null;
  const d = att8 - national;
  return d >= 5 ? 'strong' : d >= 0 ? 'good' : d >= -5 ? 'mixed' : 'weak';
}
export function bandOfsted(overall) { return OFSTED_BAND[String(overall ?? '').trim().toLowerCase()] ?? null; }

const OLD_POINTS = { outstanding: 3, good: 2, 'requires improvement': 1, inadequate: 0 };
const OLD_AREAS = ['qualityOfEducation', 'behaviour', 'personalDevelopment', 'leadership'];
export const STALE_YEARS = 6;
const ageYears = (d, now) => { const t = Date.parse(d); return Number.isNaN(t) ? null : (now - t) / (365.25 * 864e5); };

/**
 * What the Ofsted page lets us say about inspection, newest evidence first, and never a stale grade as current:
 *   1. the latest inspection's own overall grade;  2. its area grades (old framework: average of the four main areas;
 *   report card: see bandReportCard);  3. the last graded inspection, but only if it is at most 6 years old.
 * An older grade is still SHOWN (with its date and "out of date") but not banded.
 * @returns {{band:string|null, text:string, basis:string}|null}
 */
export function inspectionSignal(o, now = Date.now()) {
  if (!o) return null;
  const month = (d) => (d ? String(d).replace(/^\d{1,2}\s+/, '') : '');
  const latest = o.pageDate ?? o.date ?? null;
  const direct = bandOfsted(o.pageOverall);
  if (direct) return { band: direct, text: `${o.pageOverall}${latest ? ` (${month(latest)})` : ''}`, basis: 'overall' };
  const oldPts = OLD_AREAS.map(k => OLD_POINTS[String(o[k] ?? '').trim().toLowerCase()]).filter(x => x !== undefined);
  if (oldPts.length >= 3) {
    const band = BANDS[Math.round(oldPts.reduce((a, b) => a + b, 0) / oldPts.length + 1e-9)];
    return { band, text: `${cap(band)} (from area grades${latest ? `, ${month(latest)}` : ''})`, basis: 'areas' };
  }
  const card = bandReportCard(o);
  if (card) return { band: card, text: `${cap(card)} (report card${latest ? `, ${month(latest)}` : ''})`, basis: 'report-card' };
  const graded = bandOfsted(o.overall);
  if (graded) {
    const age = ageYears(o.date, now);
    if (age != null && age <= STALE_YEARS) return { band: graded, text: `${o.overall}${o.date ? ` (${month(o.date)})` : ''}`, basis: 'overall' };
    return { band: null, text: `${o.overall}${o.date ? ` (${month(o.date)}, out of date)` : ' (out of date)'}`, basis: 'stale' };
  }
  return latest ? { band: null, text: `ungraded visit (${month(latest)})`, basis: 'ungraded' } : null;
}

// Report cards (Ofsted, from Nov 2025) rate several areas and give no overall grade. Points per area: Exceptional 3,
// Strong standard / Expected standard 2 (Ofsted's "expected standard" is what a good school should be), Needs attention 1,
// Urgent improvement 0; the band is the rounded average over the areas present.
const REPORT_CARD_POINTS = { exceptional: 3, 'strong standard': 2, strong: 2, 'expected standard': 2, expected: 2, 'needs attention': 1, 'urgent improvement': 0 };
const REPORT_CARD_AREAS = ['achievement', 'attendance', 'curriculum', 'inclusion', 'leadershipGov', 'wellbeing', 'post16'];
export function bandReportCard(ofsted) {
  const pts = REPORT_CARD_AREAS.map(k => REPORT_CARD_POINTS[String(ofsted?.[k] ?? '').trim().toLowerCase()]).filter(x => x !== undefined);
  if (!pts.length) return null;
  return BANDS[Math.min(3, Math.max(0, Math.round(pts.reduce((a, b) => a + b, 0) / pts.length + 1e-9)))];
}

/** The average of the bands we could score (at least one needed), rounded to the nearest band. */
export function overallBand(bands) {
  const scored = bands.filter(Boolean).map(b => BANDS.indexOf(b));
  if (!scored.length) return null;
  const mean = scored.reduce((a, b) => a + b, 0) / scored.length;
  return BANDS[Math.min(3, Math.max(0, Math.round(mean + 1e-9)))];
}

// ── Phase ────────────────────────────────────────────────────────────────────────────────────────────────────────
export const GROUPS = {
  primary:       { order: 1, label: 'Primary',     scored: true },
  secondary:     { order: 2, label: 'Secondary',   scored: true },
  'all-through': { order: 3, label: 'All-through', scored: true },
  'sixth-form':  { order: 4, label: 'Sixth form',  scored: false },
  special:       { order: 5, label: 'Special',     scored: false },
  independent:   { order: 6, label: 'Independent', scored: false, banded: true },     // not part of the state-school assessment (depth, access, evidence), but banded like any other school
  nursery:       { order: 7, label: 'Nursery',     scored: false },
  other:         { order: 8, label: 'Other',       scored: false },
};

/** From the GIAS record: the statutory age range decides phase, so all-through schools are never lost in "Other". */
export function classifySchool(s) {
  const type = String(s['TypeOfEstablishment (name)'] ?? '').toLowerCase();
  const phase = String(s['PhaseOfEducation (name)'] ?? '').toLowerCase();
  const lo = Number(s.StatutoryLowAge), hi = Number(s.StatutoryHighAge);
  if (/special/.test(type)) return 'special';
  if (/independent/.test(type)) return 'independent';
  if (phase === 'nursery' || (!Number.isNaN(hi) && hi <= 5)) return 'nursery';
  if (Number.isNaN(lo) || Number.isNaN(hi)) return 'other';
  if (lo >= 14) return 'sixth-form';
  if (lo <= 8 && hi >= 15) return 'all-through';
  if (hi <= 12) return 'primary';                       // infant, junior, first and primary schools
  if (lo >= 7 && hi <= 14) return 'other';              // middle schools
  if (lo >= 9 && hi >= 13) return 'secondary';
  return 'other';
}

// ── Walking distance ─────────────────────────────────────────────────────────────────────────────────────────────
/** Walking is "much longer" when it is at least 1.5x the straight line AND at least 0.3 mi further. */
export function isDetour(straightMi, walkMi) {
  return walkMi != null && straightMi != null && walkMi >= 1.5 * straightMi && walkMi - straightMi >= 0.3;
}

/**
 * One request for every school: origin first, then each school. Free OpenStreetMap-based service with no SLA, so any
 * failure returns null and the table falls back to (labelled) straight-line distances.
 * @returns {Promise<Map<string,{miles:number, minutes:number}>|null>}
 */
/** How long to wait for the router. It HOLDS a second request for about 10 s, so this must be well over that (it was 8 s). */
export const WALK_TIMEOUT_MS = 14000;

async function walkOnce(origin, schools, { fetchFn = fetch, timeoutMs = WALK_TIMEOUT_MS, retries = 1, backoffMs, outcome = {} } = {}) {
  const baseBackoff = setting(backoffMs, 'ROUTER_BACKOFF_MS', 1500);
  if (!schools.length) return new Map();
  const coords = [origin, ...schools].map(p => `${p.lon},${p.lat}`).join(';');
  // A free service with no SLA: one retry for a timeout or a 5xx, and the REASON is recorded so a failure explains itself.
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchFn(`${WALK_URL}/${coords}?sources=0&annotations=distance,duration`, {
        headers: { 'User-Agent': 'SchoolScanner/1.0 (school choice research)' }, signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        outcome.reason = `HTTP ${res.status}`;
        if (res.status >= 500 || res.status === 429) {
          // HTTP 429 = too many requests. The router says how long to wait (Retry-After, seconds); otherwise wait longer each time.
          const told = Number(res.headers?.get?.('retry-after'));
          if (attempt < retries) await sleep(Math.min(5000, Math.max(baseBackoff * (attempt + 1), Number.isFinite(told) ? told * 1000 : 0)));
          continue;
        }
        return null;
      }
      const d = await res.json();
      if (d.code !== 'Ok' || !d.distances?.[0]) { outcome.reason = `routing code ${d.code ?? 'none'}`; return null; }
      const out = new Map();
      schools.forEach((s, i) => {
        const m = d.distances[0][i + 1], t = d.durations?.[0]?.[i + 1];
        if (m != null && t != null) out.set(String(s.urn), { miles: m / 1609.344, minutes: t / 60 });
      });
      delete outcome.reason;
      return out;
    } catch (err) {
      outcome.reason = `${err?.name ?? 'Error'}: ${String(err?.message ?? err).slice(0, 80)}`;
      if (err?.name === 'TimeoutError') break;       // the router holds a second request for ~10 s; asking again only queues behind it
      if (attempt < retries) await sleep(baseBackoff * (attempt + 1));
    }
  }
  return null;
}

const sleep = (ms) => (ms > 0 ? new Promise(r => setTimeout(r, ms)) : Promise.resolve());
/** An option if given, else the environment variable (tests set these to 0), else the built-in value. */
const setting = (opt, envName, dflt) => opt ?? (process.env[envName] != null && process.env[envName] !== '' ? Number(process.env[envName]) : dflt);

// The schools table and the stations lookup both use this one free router, whose fair-use limit is about ONE request a second.
// Live, the stations call (first) always worked and the schools call (half a second later) got HTTP 429 every time, even after a retry
// 0.4 s later. So calls take turns AND keep at least ROUTER_MIN_GAP_MS between the end of one and the start of the next.
let routerQueue = Promise.resolve();
let routerLastDone = 0;
/**
 * THE router's real limit (measured 2026-12-02): about ONE request per 10 seconds per address. A second request is not refused, it is
 * HELD for roughly 10 s (live: HTTP 429 at first, then a timeout once calls were spaced out), so a search must make exactly one.
 * Everything in a Branch 3 search that needs walking times (the schools AND the stations) goes in this one request.
 * @returns {Promise<{map: Map|null, reason?: string}>}  map = id -> {miles, minutes}; null when the router failed (reason says why)
 */
export async function fetchWalkingBatch(origin, destinations, opts = {}) {
  const outcome = {};
  const map = await fetchWalking(origin, destinations, { ...opts, outcome });
  return { map, reason: map ? undefined : outcome.reason };
}

export function fetchWalking(origin, schools, opts = {}) {
  const gap = setting(opts.minGapMs, 'ROUTER_MIN_GAP_MS', 1200);
  const run = routerQueue.then(async () => {
    await sleep(routerLastDone + gap - Date.now());
    try { return await walkOnce(origin, schools, opts); } finally { routerLastDone = Date.now(); }
  });
  routerQueue = run.catch(() => {});
  return run;
}

// ── Headline results (reuses the parity-verified EES mapping) ─────────────────────────────────────────────────────
async function headline(urn, key, fetchJson) {
  const spec = loadEesMap()[key];
  const data = await fetchJson(eesQueryUrl(spec.dataSetId, urn));
  if (!data || !Array.isArray(data.results)) return { failed: true };
  if (!data.results.length) return {};
  const vars = Object.fromEntries(buildNamespace(spec, data.results).map(r => [r.variable, r.value]));
  const num = (v) => (v == null ? null : Number(String(v).replace('%', '')));
  if (key === 'KS2') return { rwm: num(vars.PTRWM_EXP) };
  if (key === 'KS5') return { alevelGrade: vars.TALLPPEGRD_ALEV_1618 && vars.TALLPPEGRD_ALEV_1618 !== 'x' ? String(vars.TALLPPEGRD_ALEV_1618) : null, alevelPts: num(vars.TALLPPE_ALEV_1618) };
  return { att8: num(vars.ATT8SCR) };
}

/**
 * An independent school's inspection, as the same {band, text, basis} signal a state school has: the ISI result (matched by postcode in the bundled
 * index; its academic judgment sets the band, a report over six years old or a compliance-only report is shown but not banded), else the school's Ofsted
 * page. GCSE is deliberately NOT looked up for an independent school: most sit IGCSEs, which the DfE's Attainment 8 leaves out, so the published number is
 * absurdly low (University College School 15.9, Fine Arts College 11.3). A-level is regulated and counted, so that is the one results measure.
 */
async function independentInspection(s, urn, deps) {
  let isi = null;
  try { isi = deps.isiLookup?.({ name: s.EstablishmentName, postcode: s.Postcode, now: deps.now }) ?? null; } catch { isi = null; }
  if (isi) {
    const graded = !isi.compliance && !isi.stale ? bandIsi(isi.academic ?? isi.personal) : null;
    return { band: graded, text: ISI_REPORT_LINKS ? `${isi.text} · [report](${isi.url})` : isi.text, basis: isi.compliance ? 'compliance' : isi.stale ? 'stale' : graded ? 'overall' : 'ungraded' };
  }
  const ofsted = await deps.getOfsted(urn).catch(() => null);
  return ofsted ? inspectionSignal(ofsted, deps.now ?? Date.now()) : null;
}

/** Runs `fn` over `items`, at most `n` at a time, keeping order. */
export async function mapLimit(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

// ── Who can realistically get in ───────────────────────────────────────────────────────────────────────────────────
// A "Strong" school that admits only one faith, or only girls, is not open to most children. This is derived from what we
// have (GIAS gender and admissions policy, and the school's name): it is a WARNING, not an admissions check, and says so.
const FAITH_RE = /\b(church of england|c of e|cofe|catholic|christian|anglican|methodist|jewish|muslim|islamic|hindu|sikh|quaker|orthodox)\b|\brc\b/i;
export function restrictionsOf({ name, gender, admissions }) {
  const out = [];
  if (FAITH_RE.test(name ?? '')) out.push('faith');
  if (/^girls$/i.test(gender ?? '')) out.push('girls only');
  if (/^boys$/i.test(gender ?? '')) out.push('boys only');
  if (/selective/i.test(admissions ?? '') && !/non-selective/i.test(admissions ?? '')) out.push('selective');
  return out;
}

// ── Rows ─────────────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * @param {object} p
 * @param {{lat:number, lon:number}} p.origin
 * @param {object[]} p.schools  GIAS index records with distanceMiles (straight line)
 * @param {{map:Map|null, reason?:string}} [p.walking]  the result of the search's one router request, if already made
 * @param {object} p.deps  { fetchJson(url), getOfsted(urn)->{overall,date}|null, national:{KS2:{PTRWM_EXP},KS4:{ATT8SCR}}, fetchFn?, log? }
 */
export async function buildAreaSchoolRows({ origin, schools, deps, walking: given }) {
  const { fetchJson, getOfsted, national, fetchFn, log = () => {} } = deps;
  // Walking times normally come from the ONE shared router request for the whole search (fetchWalkingBatch); fetched here only if not given
  const { map: walking, reason } = given ?? await fetchWalkingBatch(origin, schools, { fetchFn });
  log('area_schools_walking', { requested: schools.length, ok: walking ? schools.filter(s => walking.has(String(s.urn))).length : 0, available: !!walking, ...(walking ? {} : { reason }) });

  const rows = await mapLimit(schools, 8, async (s) => {
    const group = classifySchool(s);
    const urn = String(s.urn);
    const row = {
      urn, name: s.EstablishmentName, group, label: GROUPS[group].label,
      ages: s.StatutoryLowAge != null && s.StatutoryHighAge != null ? `${s.StatutoryLowAge}–${s.StatutoryHighAge}` : null,
      roll: s.NumberOfPupils ? Number(s.NumberOfPupils) : null,
      type: s['TypeOfEstablishment (name)'] ?? null, gender: s['Gender (name)'] ?? null, admissions: s['AdmissionsPolicy (name)'] ?? null,
      straightMi: s.distanceMiles, walk: walking?.get(urn) ?? null,
      ofsted: null, ks2: null, ks4: null, bands: {},
    };
    row.detour = isDetour(row.straightMi, row.walk?.miles);
    row.restrictions = restrictionsOf(row);
    if (!isBanded(row)) return row;                            // listed, not banded
    row.independent = group === 'independent';
    const hi = Number(s.StatutoryHighAge);
    // The results measures follow the key stages the school TEACHES: primary KS2 (reading, writing, maths); to 16 or beyond, Attainment 8 (state schools
    // only); to 18, A-level. An independent school has A-level only (see independentInspection).
    const wantKs2 = !row.independent && (group === 'primary' || group === 'all-through');
    const wantKs4 = !row.independent && (group === 'secondary' || group === 'all-through');
    const wantKs5 = (group === 'secondary' || group === 'all-through' || group === 'independent') && hi >= 18;
    const [insp, ks2, ks4, ks5] = await Promise.all([
      row.independent ? independentInspection(s, urn, deps) : getOfsted(urn).catch(() => null).then(o => inspectionSignal(o, deps.now ?? Date.now())),
      wantKs2 ? headline(urn, 'KS2', fetchJson) : null,
      wantKs4 ? headline(urn, 'KS4', fetchJson) : null,
      wantKs5 ? headline(urn, 'KS5', fetchJson).catch(() => ({ failed: true })) : null,
    ]);
    row.ofsted = insp;                                        // { band, text, basis } | null
    row.ks2 = ks2; row.ks4 = ks4; row.ks5 = ks5;
    row.bands.inspection = insp?.band ?? null;
    row.bands.ks2 = bandPrimaryResults(ks2?.rwm, national.KS2.PTRWM_EXP);
    row.bands.ks4 = bandSecondaryResults(ks4?.att8, national.KS4.ATT8SCR);
    row.bands.ks5 = bandAlevelResults(ks5?.alevelPts, national.KS5?.AVG_PTS);
    // THE shared rule: each measure is banded against England, the results band is the average of the measures this school has, and the overall
    // band is the average of the inspection band and the results band.
    row.bands.results = overallBand([row.bands.ks2, row.bands.ks4, row.bands.ks5]);
    row.bands.overall = overallBand([row.bands.inspection, row.bands.results]);
    // an overall that rests on one measure says so, rather than looking as solid as one with both
    row.bands.basis = row.bands.inspection && row.bands.results ? 'both' : row.bands.inspection ? 'inspection only' : row.bands.results ? 'results only' : null;
    return row;
  });

  rows.sort((a, b) => GROUPS[a.group].order - GROUPS[b.group].order
    || (a.walk?.miles ?? a.straightMi) - (b.walk?.miles ?? b.straightMi)
    || a.name.localeCompare(b.name));
  return { rows, walkingAvailable: !!walking, walkingReason: walking ? undefined : reason };
}

// ── A phase with no state school within the mile: the nearest ones further out ────────────────────────────────────
const PHASE_GROUPS = { primary: ['primary', 'all-through'], secondary: ['secondary', 'all-through'] };
/** Which phases have no state school in the main (one-mile) table. ['primary'], ['secondary'], both, or none. */
export function missingPhases(rows) {
  return Object.keys(PHASE_GROUPS).filter(ph => !rows.some(r => PHASE_GROUPS[ph].includes(r.group) && GROUPS[r.group].scored));
}
/**
 * From a wider search (GIAS index records with distanceMiles), the nearest open state schools of each MISSING phase, at most FURTHER_MAX per phase,
 * nearest first, each school once. Schools already in the main table are skipped.
 */
export function nearestOfPhases(candidates, missing, rows = []) {
  const have = new Set(rows.map(r => String(r.urn)));
  const chosen = new Map();
  for (const ph of missing) {
    candidates
      .filter(c => !have.has(String(c.urn)) && PHASE_GROUPS[ph].includes(classifySchool(c)))
      .sort((a, b) => a.distanceMiles - b.distanceMiles)
      .slice(0, FURTHER_MAX)
      .forEach(c => chosen.set(String(c.urn), c));
  }
  return [...chosen.values()].sort((a, b) => a.distanceMiles - b.distanceMiles);
}

// ── A critical reading of the whole table ──────────────────────────────────────────────────────────────────────────
// The model used to write the headline and the area scorecard from its own impression, and was too kind: "a workable
// secondary offer" over a table where only one open-access secondary school was well evidenced and Good. These ratings
// are computed from the table by fixed rules, replace the model's scorecard, and are handed to the model as facts.
export const REACHABLE_MINUTES = 25;                                   // a child's daily walk: beyond this a school is not "local"
const current = (r) => ['overall', 'areas', 'report-card'].includes(r.ofsted?.basis);
const goodPlus = (r) => r.bands?.overall === 'strong' || r.bands?.overall === 'good';
const minutesOf = (r) => r.walk?.minutes ?? (r.straightMi != null ? r.straightMi * 22 : Infinity);
const byDepth = (n) => (n >= 3 ? 'strong' : n === 2 ? 'good' : n === 1 ? 'mixed' : 'weak');
const names = (rs) => rs.map(r => r.name).join(', ');

export function assessArea(rows, further = null) {
  const searched = Array.isArray(further);          // null = the wider search was not made (switched off, or no phase was missing)
  further = further ?? [];
  const state = rows.filter(r => GROUPS[r.group].scored);
  const phase = (groups) => {
    const all = state.filter(r => groups.includes(r.group));
    const near = all.filter(r => minutesOf(r) <= REACHABLE_MINUTES);
    const good = near.filter(goodPlus);
    const solid = good.filter(r => r.bands.basis === 'both');             // Strong/Good on inspection AND results
    const open = solid.filter(r => !r.restrictions?.length);
    const restricted = good.filter(r => r.restrictions?.length);
    const weak = near.filter(r => r.bands?.overall === 'weak' || r.bands?.overall === 'mixed');
    // A phase with no state school inside the mile is looked for further out (FURTHER_MILES, straight-line, nearest first). Those schools need a bus or a
    // bike, so they can show depth but never "Strong": the rating from them is capped at Good, and with none at all the phase is NOT RATED, never Weak.
    const far = further.filter(r => groups.includes(r.group) && GROUPS[r.group].scored);
    const farGood = far.filter(goodPlus);
    const farOpen = farGood.filter(r => r.bands.basis === 'both' && !r.restrictions?.length);
    const furtherOut = { searched, all: far, good: farGood, open: farOpen, restricted: farGood.filter(r => r.restrictions?.length), rating: far.length ? (byDepth(farOpen.length) === 'strong' ? 'good' : byDepth(farOpen.length)) : 'unknown' };
    return { all, near, good, solid, open, restricted, weak, furtherOut, rating: all.length ? byDepth(open.length) : furtherOut.rating };
  };
  const primary = phase(['primary', 'all-through']);
  const secondary = phase(['secondary', 'all-through']);
  const openShare = secondary.good.length ? secondary.good.filter(r => !r.restrictions?.length).length / secondary.good.length : 0;
  const farShare = secondary.furtherOut.good.length ? secondary.furtherOut.good.filter(r => !r.restrictions?.length).length / secondary.furtherOut.good.length : 0;
  const accessOf = (share) => (share >= 0.8 ? 'strong' : share >= 0.6 ? 'good' : share >= 0.4 ? 'mixed' : 'weak');
  const access = secondary.all.length ? accessOf(openShare) : secondary.furtherOut.good.length ? accessOf(farShare) : 'unknown';
  const evidenceShare = state.length ? state.filter(current).length / state.length : 0;
  const evidence = !state.length ? 'unknown' : evidenceShare >= 0.75 ? 'good' : evidenceShare >= 0.5 ? 'mixed' : 'weak';
  const independents = rows.filter(r => r.group === 'independent');
  const private_ = independents.length >= 4 ? 'good' : independents.length >= 2 ? 'mixed' : 'weak';
  // Strong or Good state schools that have entry criteria (selective, faith, single-sex), either phase, once each: the "open to any child" depth
  // rows leave them out by design, so they are counted here (Kingston's Tiffin School read as Weak secondary depth)
  const seen = new Set();
  const isSelective = (r) => (r.restrictions ?? []).some(x => /selective/i.test(x));
  const restrictedAll = [...primary.restricted, ...secondary.restricted].filter(r => !seen.has(r.urn ?? r.name) && seen.add(r.urn ?? r.name))
    .sort((x, y) => Number(isSelective(y)) - Number(isSelective(x)));                    // selective schools first: they are what a parent asks about (grammar schools)
  return { primary, secondary, access, openShare, evidence, evidenceShare, stateCount: state.length, currentCount: state.filter(current).length, independents, private: private_, restrictedAll };
}

/** The area scorecard, computed. Same shape as the model's scorecard so the page draws it unchanged. */
/** What the scorecard says for a phase with no state school within a mile: what was found further out (or that nothing was), and how it was rated. */
function furtherNote(p, label) {
  const f = p.furtherOut;
  if (!f.searched) return `No state ${label} within a mile.`;
  if (!f.all.length) return `No state ${label} within a mile, and none found within ${FURTHER_MILES} miles: this is not rated.`;
  return `No state ${label} within a mile. Within ${FURTHER_MILES} miles (straight-line distances; getting there takes a bus or a bike): ${f.open.length} of ${f.all.length} are Strong or Good on both inspection and results and open to any child${f.open.length ? ` (${names(f.open)})` : ''}. Rated from these, and never above Good, because none is within walking reach.`;
}

export function areaScorecard(a) {
  const pct = (x) => `${Math.round(x * 100)}%`;
  // Only when there is something to report: a row that said "Weak" because every good school is open to all would be a false alarm
  const entry = a.restrictedAll ?? [];
  const shown = entry.slice(0, 3).map(r => `${r.name}: ${r.restrictions.join(', ')}`).join('; ') + (entry.length > 3 ? ` and ${entry.length - 3} more` : '');
  const entryRow = entry.length ? [{ dimension: 'Schools with entry criteria', rating: 'unknown',        // not rated: whether they are options depends on the child (test, faith, sex)
    note: `${entry.length} Strong or Good state school${entry.length === 1 ? '' : 's'} within a ${REACHABLE_MINUTES}-minute walk ${entry.length === 1 ? 'has' : 'have'} entry criteria (${shown}). They are not counted as open to any child above, and this row is not rated: whether a child can get in depends on the test, the faith criteria or the child's sex.` }] : [];
  return [
    { dimension: 'State primary depth', rating: a.primary.rating,
      note: a.primary.all.length
        ? `${a.primary.open.length} state primaries within a ${REACHABLE_MINUTES}-minute walk are Strong or Good on both inspection and results and open to any child (of ${a.primary.all.length} within a mile).`
        : furtherNote(a.primary, 'primary school') },
    { dimension: 'State secondary depth', rating: a.secondary.rating,
      note: a.secondary.all.length
        ? `Only ${a.secondary.open.length} of ${a.secondary.all.length} state secondary schools within a mile is Strong or Good on both inspection and results and open to any child within a ${REACHABLE_MINUTES}-minute walk${a.secondary.restricted.length ? `; the others that look strong are restricted (${a.secondary.restricted.map(r => `${r.name}: ${r.restrictions.join(', ')}`).join('; ')})` : ''}.`
        : furtherNote(a.secondary, 'secondary school') },
    ...entryRow,
    { dimension: 'Access realism (secondary)', rating: a.access,
      note: a.secondary.good.length ? `${pct(a.openShare)} of the Strong or Good secondary schools within reach are open to any child (not faith-limited, single-sex or selective). Admissions rules and oversubscription were not checked.`
        : !a.secondary.all.length && a.secondary.furtherOut.good.length ? `${pct(a.secondary.furtherOut.good.filter(r => !r.restrictions?.length).length / a.secondary.furtherOut.good.length)} of the Strong or Good secondary schools within ${FURTHER_MILES} miles are open to any child (not faith-limited, single-sex or selective). Admissions rules and oversubscription were not checked.`
        : !a.secondary.all.length ? 'No state secondary school to assess within a mile.' : 'No Strong or Good secondary school within reach to assess.' },
    { dimension: 'Evidence quality', rating: a.evidence,
      note: !a.stateCount ? 'No state school within a mile to assess.' : `${a.currentCount} of ${a.stateCount} state schools have a graded Ofsted inspection from the last six years; the others have only an ungraded visit, an older grade, or no inspection evidence. Results are one year of attainment, not progress.` },
    { dimension: 'Private options', rating: a.private,
      note: a.independents.length ? `${a.independents.length} independent school${a.independents.length === 1 ? '' : 's'} within a mile (inspection and A-level results in the table; not part of the state-school ratings above).` : 'No independent school within a mile.' },
  ];
}

const furtherSentence = (p) => (!p.furtherOut.searched ? '' : p.furtherOut.all.length
  ? ` Within ${FURTHER_MILES} miles (straight-line distances, so a bus or a bike), ${p.furtherOut.open.length} of ${p.furtherOut.all.length} are Strong or Good on both inspection and results and open to any child${p.furtherOut.open.length ? ` (${names(p.furtherOut.open)})` : ''}.`
  : ` None was found within ${FURTHER_MILES} miles either.`);

/** A plain-English reality check, added to the headline so an optimistic summary cannot stand alone. */
export function realityCheckLines(a) {
  const parts = [];
  const resultsOnly = a.primary.good.filter(r => r.bands.basis !== 'both' && !r.restrictions?.length).length;
  parts.push(a.primary.all.length
    ? `${a.primary.open.length} of ${a.primary.all.length} state primaries within a mile are Strong or Good on both inspection and results, open to any child and within a ${REACHABLE_MINUTES}-minute walk${resultsOnly ? ` (${resultsOnly} more look good on results alone, without a current graded inspection)` : ''}.`
    : `There is no state primary school within a mile.${furtherSentence(a.primary)}`);
  if (a.secondary.all.length) {
    const restricted = a.secondary.restricted.map(r => `${r.name} (${r.restrictions.join(', ')})`);
    const secResultsOnly = a.secondary.good.filter(r => r.bands.basis !== 'both' && !r.restrictions?.length);
    parts.push(`For secondary the picture is thinner: ${a.secondary.open.length} of ${a.secondary.all.length} state secondaries within a mile${a.secondary.open.length ? ` (${names(a.secondary.open)})` : ''} meet the same test${secResultsOnly.length ? `; ${names(secResultsOnly)} look${secResultsOnly.length === 1 ? 's' : ''} good on results alone, without a current graded inspection` : ''}${restricted.length ? `; the strongest-looking others are restricted: ${restricted.join('; ')}` : ''}${a.secondary.weak.length ? `; ${names(a.secondary.weak)} ${a.secondary.weak.length === 1 ? 'is' : 'are'} banded Mixed or Weak` : ''}.`);
  } else parts.push(`There is no state secondary school within a mile.${furtherSentence(a.secondary)}`);
  parts.push(`Only ${a.currentCount} of ${a.stateCount} state schools have a graded Ofsted inspection from the last six years, and results are attainment, not progress (Progress 8 is not published), so they partly reflect who each school admits. Check admissions rules and visit before relying on any of this.`);
  return parts;
}
/** The same text as one string (kept for callers and tests that want a single paragraph). */
export function realityCheck(a) { return realityCheckLines(a).join(' '); }

/** The headline block: the model's own summary, then a bulleted Reality check (paragraphs and bullets render on the page). */
export function summaryWithRealityCheck(modelSummary, a) {
  const [primary, secondary, evidence] = realityCheckLines(a);
  const lead = String(modelSummary ?? '').trim();
  return `${lead ? `${lead}\n\n` : ''}**Reality check**\n- ${primary}\n- ${secondary}\n- ${evidence}`;
}

// ── Rendering ────────────────────────────────────────────────────────────────────────────────────────────────────
const cap = (b) => (b ? b[0].toUpperCase() + b.slice(1) : '');
const BAND_FOR_WORD = { strong: 'Strong', good: 'Good', mixed: 'Mixed', weak: 'Weak' };

export const CRITERIA_TEXT = [
  '**How the bands work** (Strong, Good, Mixed or Weak; the same rules for every school):',
  '- **Inspection**: the latest Ofsted grade (Outstanding = Strong, Good = Good, Requires improvement = Mixed, Inadequate = Weak). For independent schools the ISI judgment on pupils\' academic achievement (Excellent = Strong, Good = Good, Sound = Mixed, Unsatisfactory = Weak) or, if ISI does not inspect the school, Ofsted\'s. Grades over six years old are shown but not banded. About three in four ISI schools are rated Excellent, so read the report.',
  '- **Results**: each key stage the school teaches is compared with England: primary reading, writing and maths; secondary Attainment 8; sixth-form A-level average points. Strong = well above, Good = at or above, Mixed = a little below, Weak = well below; a school\'s results band is the average of its measures. This is attainment, not progress (Progress 8 is not published), so it partly reflects who the school admits. Independent schools are banded on A-level only: most sit IGCSEs, which the DfE\'s GCSE figure leaves out, so it comes out misleadingly low.',
  '- **Overall**: the average of the inspection band and the results band. Special and nursery schools are listed, not scored.',
];

function resultsCell(r) {
  const parts = [];
  if (!r.independent && r.ks2?.rwm != null) parts.push(`reading, writing & maths ${r.ks2.rwm}%`);
  if (!r.independent && r.ks4?.att8 != null) parts.push(`Attainment 8 ${r.ks4.att8}`);       // never a GCSE figure for an independent school (IGCSEs)
  if (r.ks5?.alevelGrade) parts.push(`A-level average grade ${r.ks5.alevelGrade}`);
  if (!parts.length) {
    if (r.ks2?.failed || r.ks4?.failed || r.ks5?.failed) return '—';
    const hi = Number(String(r.ages ?? '').split('–')[1]);
    if (r.independent) return hi >= 18 ? 'no published A-level results' : '—';      // a school that stops before 18 has no A-level results; its GCSE figure is not used (see independentInspection)
    return hi && hi <= 8 ? 'n/a (infant school)' : 'no results yet';        // infants sit no KS2 tests
  }
  return r.bands.results ? `${cap(r.bands.results)} (${parts.join(' · ')})` : parts.join(' · ');
}
function inspectionCell(r) { return r.ofsted?.text ?? '—'; }
function walkCell(r, walkingAvailable) {
  if (r.walk) return `${r.walk.miles.toFixed(1)} mi · ${Math.round(r.walk.minutes)} min${r.detour ? ' ⚠' : ''}`;
  return walkingAvailable ? `${r.straightMi} mi (straight line)` : `${r.straightMi} mi*`;
}
function schoolCell(r) {
  const extras = [r.roll ? `${r.roll} pupils` : null, ...(r.restrictions ?? restrictionsOf(r))].filter(Boolean);
  return `**${r.name}**${extras.length ? ` (${extras.join(', ')})` : ''}`;
}

/** The A2 section: intro, one sorted table, criteria and distance notes. */
export function renderAreaSchools(rows, { where, walkingAvailable, walkingReason, widened = false, origin = '', further = [], extra = [] }) {
  if (!rows.length) return null;
  const lines = [];
  const scored = rows.filter(isBanded).length;
  if (origin) lines.push(`_${origin}_\n`);
  lines.push(`${rows.length} schools within ${widened ? '2 miles' : 'a mile'} of ${where} as the crow flies (${scored} schools banded; the rest are listed, not scored). Sorted by phase, then by walking distance, which is the number that matters. This table lists every school; "Where to look first" below picks a short list from it.\n`);
  // Extra columns the tailoring step asked for (the parent's "what matters"): one per fact, after the standard ones; a school without the figure shows a dash
  const extraHead = extra.map(c => ` ${c.header} |`).join('');
  const extraSep = extra.map(() => '---|').join('');
  const extraCells = (r) => extra.map(c => ` ${c.cells.get(r.urn) ?? '—'} |`).join('');
  lines.push(`| School | Phase · ages | Walk | Inspection | Results | Overall |${extraHead}`);
  lines.push(`|---|---|---:|---|---|---|${extraSep}`);
  const cellsOf = (r) => {
    const sc = isBanded(r);
    return `${sc ? inspectionCell(r) : '—'} | ${sc ? resultsCell(r) : '—'} | ${sc ? (r.bands.overall ? `${cap(r.bands.overall)}${r.bands.basis === 'both' ? '' : ` (${r.bands.basis})`}` : '—') : 'not scored'}`;
  };
  for (const r of rows) {
    const phase = `${r.label}${r.ages ? ` · ${r.ages}` : ''}`;
    lines.push(`| ${schoolCell(r)} | ${phase} | ${walkCell(r, walkingAvailable)} | ${cellsOf(r)} |${extraCells(r)}`);
  }
  lines.push('');
  if (rows.some(r => r.detour)) lines.push('⚠ The walk is at least 1.5 times the straight-line distance (a river, railway or tunnel is in the way), so it is further than it looks on a map.\n');
  const nSecondary = rows.filter(r => r.group === 'secondary' || r.group === 'all-through').length;
  if (nSecondary < 3) lines.push(`_Only ${nSecondary === 0 ? 'no' : nSecondary} secondary or all-through school${nSecondary === 1 ? ' is' : 's are'} within a mile. Secondary schools often draw from much further away, so check the wider area before deciding._\n`);
  if (further.length) {
    const phases = [...new Set(further.map(r => (/^(primary)$/.test(r.group) ? 'primary' : 'secondary')))];
    lines.push(`**Nearest state ${phases.join(' and ')} schools, ${RADIUS_MILES} to ${FURTHER_MILES} miles away**`);
    lines.push(`_There is no state ${phases.join(' or ')} school within a mile, so the nearest are listed here, with the same bands. Distances are straight-line, not walking routes: the real journey is longer and takes a bus or a bike. These are used for the area ratings, which are capped at Good because they are not within walking reach._\n`);
    lines.push(`| School | Phase · ages | Distance | Inspection | Results | Overall |${extraHead}`);
    lines.push(`|---|---|---:|---|---|---|${extraSep}`);
    for (const r of further) lines.push(`| ${schoolCell(r)} | ${r.label}${r.ages ? ` · ${r.ages}` : ''} | ${r.straightMi} mi (straight line) | ${cellsOf(r)} |${extraCells(r)}`);
    lines.push('');
  }
  lines.push(walkingAvailable
    ? '_Walking distances use OpenStreetMap routes from the postcode centre; check the route and crossings yourself._'
    : `_*Straight-line distances (the walking-route service did not answer${walkingReason ? `: ${walkingReason}` : ''}). Rivers, railways and tunnels can make the real walk much longer._`);
  lines.push('');
  lines.push(CRITERIA_TEXT.join('\n'));
  return { heading: 'A2. Nearby Schools', body: lines.join('\n'), flag: 'none' };
}

/** Compact text for the model: the same facts the reader sees, so its shortlist cannot contradict the table. */
export function areaSchoolsModelBlock(rows, where, national, further = null) {
  const describe = (r) => {
    const bits = [`${r.name} (URN ${r.urn})`, `${r.label}${r.ages ? ` ${r.ages}` : ''}`];
    bits.push(r.walk ? `walk ${r.walk.miles.toFixed(1)} mi/${Math.round(r.walk.minutes)} min${r.detour ? ' (LONG DETOUR vs straight line)' : ''}` : `${r.straightMi} mi straight line`);
    if (r.restrictions?.length) bits.push(`RESTRICTED: ${r.restrictions.join(', ')}`);
    if (isBanded(r)) {
      bits.push(`${r.independent ? 'Inspection' : 'Ofsted'}: ${(r.ofsted?.text ?? 'none').replace(/ · \[report\]\([^)]*\)/, '')}`);
      if (r.ks2?.rwm != null) bits.push(`KS2 RWM expected ${r.ks2.rwm}% (national ${national.KS2.PTRWM_EXP}%)`);
      if (r.ks4?.att8 != null) bits.push(`Attainment 8 ${r.ks4.att8} (national ${national.KS4.ATT8SCR})`);
      if (r.ks5?.alevelGrade) bits.push(`A-level average grade ${r.ks5.alevelGrade}${r.ks5.alevelPts != null ? ` (${r.ks5.alevelPts} points; England ${national.KS5?.AVG_PTS})` : ''}`);
      bits.push(`overall band: ${r.bands.overall ?? 'unscored'}`);
    } else bits.push('not scored');
    return `- ${bits.join(' | ')}`;
  };
  const lines = rows.map(describe);
  const farLines = (further ?? []).map(describe);
  const a = assessArea(rows, further);
  const facts = areaScorecard(a).map(x => `- ${x.dimension}: ${x.rating.toUpperCase()}. ${x.note}`).join('\n');
  return `\n\n---\n## Pre-fetched school table for ${where} (already shown to the user as section A2; do NOT repeat or re-derive it)\n${lines.join('\n')}${farLines.length ? `\n\n## Nearest state schools of a phase with none within a mile (1 to ${FURTHER_MILES} miles, straight-line; need a bus or a bike; also shown in A2)\n${farLines.join('\n')}` : ''}\n\n## Computed area assessment (fixed rules; your summary, A1, A4 and C1 MUST agree with these ratings; never call an area good where they say mixed or weak)\n${facts}\n---\n`;
}

// ── "Where to look first": the shortlist, chosen by rule (the model writes nothing in it) ────────────────────────────
// Candidates are schools within the same 25-minute walk the scorecard uses, banded Strong or Good overall. Three lists that are never ranked against
// each other: state schools open to any child; state schools with entry criteria (faith, single-sex, selective), the restriction shown; independent
// schools (banded on different evidence). Within a list: Overall band, then the results figure for the phase, then walking time. At most three a phase.
export const SHORTLIST_PER_PHASE = 3;
export const SHORTLIST_INDEPENDENT_MAX = 4;
const BAND_RANK = { strong: 3, good: 2 };
const PHASE_ORDER = { primary: 0, secondary: 1, 'all-through': 2 };
const resultsFigure = (r) => (r.group === 'primary' ? r.ks2?.rwm : r.group === 'secondary' ? r.ks4?.att8 : null) ?? -Infinity;   // comparable only within a phase

function shortlistRank(a, b) {
  return (BAND_RANK[b.bands.overall] ?? 0) - (BAND_RANK[a.bands.overall] ?? 0)
    || (resultsFigure(b) - resultsFigure(a)) || 0
    || minutesOf(a) - minutesOf(b)
    || a.name.localeCompare(b.name);
}

/** The honest caveats for one row, from the data alone. */
export function watchOut(r) {
  const w = [];
  if (r.restrictions?.length) w.push(`entry criteria: ${r.restrictions.join(', ')}`);
  if (r.bands.basis === 'results only') w.push('no current graded inspection');
  if (r.bands.basis === 'inspection only') {
    const hi = Number(String(r.ages ?? '').split('–')[1]);
    w.push(!r.independent ? 'no results yet' : hi >= 16 ? 'no comparable results figure (independent schools sit IGCSEs)' : 'no published results (independent schools do not report national tests)');
  }
  if (['mixed', 'weak'].includes(r.bands.results)) w.push(`results ${r.bands.results === 'weak' ? 'well below' : 'a little below'} England`);
  if (['mixed', 'weak'].includes(r.bands.inspection)) w.push(`inspection ${r.bands.inspection}`);
  if (r.detour) w.push('the walk is much longer than the map suggests');
  if (r.roll && r.roll < 100) w.push(`small school (${r.roll} pupils)`);
  return w.length ? w.join('; ') : 'none found in the data';
}

/** The three lists and, for the state lists, which phases have no school at all within a mile. */
export function chooseShortlist(rows) {
  const near = rows.filter(r => isBanded(r) && BAND_RANK[r.bands?.overall] && minutesOf(r) <= REACHABLE_MINUTES);
  const state = near.filter(r => GROUPS[r.group].scored);
  const perPhase = (list) => Object.keys(PHASE_ORDER).flatMap(g => list.filter(r => r.group === g).sort(shortlistRank).slice(0, SHORTLIST_PER_PHASE));
  const has = (g) => rows.some(r => r.group === g);
  const open = perPhase(state.filter(r => !r.restrictions?.length));
  return {
    open, restricted: perPhase(state.filter(r => r.restrictions?.length)),
    independent: near.filter(r => r.group === 'independent').sort(shortlistRank).slice(0, SHORTLIST_INDEPENDENT_MAX),
    noneOpen: { primary: has('primary') && !open.some(r => r.group === 'primary'), secondary: (has('secondary')) && !open.some(r => r.group === 'secondary') },
    noSchool: { primary: !has('primary'), secondary: !has('secondary') && !has('all-through') },
  };
}

/** The A3 section. */
export function renderShortlist(rows, { where, walkingAvailable } = {}) {
  const sl = chooseShortlist(rows);
  const lines = [];
  lines.push(`_Where to look first: a short list taken from the table above, not a second table of every school. It keeps only schools within a ${REACHABLE_MINUTES}-minute walk of ${where ?? 'the postcode'} that are rated Strong or Good overall, chosen by rule, not by AI; the table above has the inspection and results for each, and this list adds what to watch out for. Within each list they are ordered by Overall band, then results (reading, writing and maths, or Attainment 8), then walking time. This is where the evidence is strongest, not a ranking of the best schools: the results are attainment, not progress, so they partly reflect who each school admits, and **admissions, catchment areas and oversubscription are not checked**._\n`);
  const table = (list, { phase = true } = {}) => {
    lines.push('| School | Phase · ages | Walk | Overall | Watch-out |');
    lines.push('|---|---|---:|---|---|');
    for (const r of list) lines.push(`| ${schoolCell(r)} | ${r.label}${r.ages ? ` · ${r.ages}` : ''} | ${walkCell(r, walkingAvailable)} | ${cap(r.bands.overall)}${r.bands.basis === 'both' ? '' : ` (${r.bands.basis})`} | ${watchOut(r)} |`);
    lines.push('');
  };
  lines.push('**State schools open to any child**\n');
  if (sl.open.length) table(sl.open);
  for (const ph of ['primary', 'secondary']) {
    if (sl.noSchool[ph]) lines.push(`_There is no state ${ph} school within a mile; see the nearest further out in the table above, if one is listed._\n`);
    else if (sl.noneOpen[ph]) lines.push(`_No state ${ph} school within a ${REACHABLE_MINUTES}-minute walk is both rated Strong or Good overall and open to any child._\n`);
  }
  if (sl.restricted.length) {
    lines.push('**State schools with entry criteria**\n');
    lines.push('_Rated Strong or Good, but a child must meet the faith, single-sex or selective criteria to get in. Each is shown with its restriction; none counts as open to any child._\n');
    table(sl.restricted);
  }
  if (sl.independent.length) {
    lines.push('**Independent schools**\n');
    lines.push('_Banded on inspection and A-level results only, and never ranked against the state schools above. Fees and admissions are not checked._\n');
    table(sl.independent);
  }
  const section = { heading: 'A3. Where to look first', body: lines.join('\n').replace(/\n+$/, ''), flag: 'none' };
  Object.defineProperty(section, '_shortlist', { value: sl, enumerable: false });      // for the model block; never serialised into the response
  return section;
}

/** What the model is told about the shortlist (names only: the table is shown to the reader and the model must not repeat or re-rank it). */
export function shortlistModelBlock(section) {
  const sl = section?._shortlist;
  if (!sl) return '';
  const names = (l) => (l.length ? l.map(r => r.name).join('; ') : 'none');
  return `\n\n---\n## The shortlist (already shown to the reader as section A3 "Where to look first", chosen by fixed rules: do NOT output a shortlist table, do NOT re-rank it)\n- State schools open to any child: ${names(sl.open)}\n- State schools with entry criteria: ${names(sl.restricted)}\n- Independent schools: ${names(sl.independent)}\n---\n`;
}

/**
 * "Child fit" is a comment about the child, not a school, so it belongs UNDER the shortlist table as its own paragraph. The model puts it
 * in the table in three ways, all handled here (a prompt rule alone is not reliable):
 *   1. as the last ROW:                       | Child fit | — | — | text | — |
 *   2. run onto the end of the last row:      | Bacon's College | ... | 🟡 | **Child fit:** text
 *   3. as a line directly under the table, no blank line (markdown reads that as one more table row):  **Child fit:** text
 */
export function liftChildFitOut(body) {
  let lines = String(body ?? '').split('\n').flatMap((l) => {
    const m = /^(\s*\|.*\|)\s*(\*\*child fit:?\*\*:?|child fit:)\s*(\S.*)$/i.exec(l);              // shape 2
    return m ? [m[1], '', `**Child fit:** ${m[3].trim()}`] : [l];
  });
  const before = lines;
  lines = before.flatMap((l, i) => (i > 0 && /^\s*(?:\*\*)?child fit:?(?:\*\*)?:?\s+\S/i.test(l) && /^\s*\|/.test(before[i - 1]) ? ['', l] : [l]));   // shape 3
  const idx = lines.findIndex(l => /^\|\s*child fit\s*\|/i.test(l.trim()));                                                                 // shape 1
  if (idx < 0) return lines.join('\n');
  const text = lines[idx].split('|').slice(1, -1).map(c => c.trim())
    .filter(c => c && c !== '—' && c !== '-' && !/^child fit$/i.test(c) && !/^(?:🟢|🟡|🔴|\s)+$/u.test(c))
    .sort((a, b) => b.length - a.length)[0] ?? '';
  lines.splice(idx, 1);
  const kept = lines.join('\n').replace(/\s+$/, '');
  return text ? `${kept}\n\n**Child fit:** ${text}` : kept;
}

/** The model sometimes runs "Weaknesses:" onto the end of the last strengths bullet; it is a heading and starts its own line. */
export function splitStrengthsWeaknesses(body) { return splitRunOnLabels(body, ['Weaknesses']); }

/**
 * C1 "Area Scorecard" is written by the model and could contradict the computed scorecard in the header. Rows that match a computed
 * dimension get the computed rating; the model's other rows are left alone. Rows may be malformed (no trailing pipe).
 */
export function alignC1Ratings(body, scorecard) {
  const key = (d) => String(d ?? '').toLowerCase().replace(/\s*\(.*\)\s*$/, '').trim();
  const computed = scorecard.map(x => [key(x.dimension), x.rating]);
  const lines = String(body ?? '').split('\n');
  return lines.map((line) => {
    if (!/^\s*\|/.test(line) || /^\s*\|[\s|:-]+\|?\s*$/.test(line)) return line;                // not a table row, or the separator
    const cells = line.trim().replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map(c => c.trim());
    if (cells.length < 2 || /^dimension$/i.test(cells[0])) return line;                         // too short, or the header
    const hit = computed.find(([k]) => k && (key(cells[0]) === k || key(cells[0]).startsWith(k)));
    if (!hit) return line;
    cells[1] = hit[1][0].toUpperCase() + hit[1].slice(1);
    return `| ${cells.join(' | ')} |`;
  }).join('\n');
}

/**
 * C4 for Branch 3, written by code: the government data actually behind the tables, with real links. The model used to write
 * this section from memory (it listed school home pages it had never retrieved). Web pages the model DID retrieve are added by the
 * response pipeline as "Secondary Sources"; `hasSecondary` says whether any exist, so the page can say so plainly when none do.
 */
export function branch3Sources(used, { hasSecondary = false, webResearch = true } = {}) {
  const L = ['**Primary Sources** (the data behind the tables above, fetched when you asked):'];
  L.push('- [Get Information About Schools](https://www.get-information-schools.service.gov.uk/): the school register (ages, type, size, location)');
  L.push('- [Ofsted inspection reports](https://reports.ofsted.gov.uk/): inspection grades and dates');
  L.push('- [DfE Explore Education Statistics](https://explore-education-statistics.service.gov.uk/): key stage 2 and key stage 4 results');
  if (used.crime) L.push('- [Police UK](https://data.police.uk/): street-level crime');
  if (used.census) L.push('- [Census 2021 via Nomis](https://www.nomisweb.co.uk/): age, qualifications, housing and cars');
  if (used.imd) L.push('- [Indices of Multiple Deprivation (MHCLG)](https://www.gov.uk/government/collections/english-indices-of-deprivation): deprivation deciles');
  if (used.income) L.push('- [ONS small area income estimates](https://www.ons.gov.uk/employmentandlabourmarket/peopleinwork/earningsandworkinghours/bulletins/smallareamodelbasedincomeestimates/previousReleases): household income (financial year ending 2018)');
  if (used.pricePaid) L.push('- [HM Land Registry Price Paid Data](https://www.gov.uk/government/collections/price-paid-data): house sales');
  if (used.stations) L.push('- [NaPTAN (Department for Transport)](https://www.gov.uk/government/publications/national-public-transport-access-node-schema): station positions');
  L.push('- [OpenStreetMap routing](https://routing.openstreetmap.de/): walking distances and times');
  L.push('');
  L.push(!webResearch
    ? '**Secondary Sources:** none. Web research is switched off for this report, so admissions rules are NOT checked here: read each school\'s own admissions policy before relying on a place.'
    : hasSecondary
    ? '**Secondary Sources** are the web pages the AI retrieved while checking admissions and school reports; they are listed in the section below.'
    : '**Secondary Sources:** none. The AI retrieved no web pages for this answer, so admissions rules were NOT checked.');
  return L.join('\n');
}
