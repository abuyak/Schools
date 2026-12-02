/**
 * police-uk.js — Branch 3 "B2. Crime & Safety" from the Police UK street-level crime API (data.police.uk).
 *
 * Free and keyless. For a point (lat, lon) it returns every crime recorded by the police within about a mile that month,
 * located to an anonymised street point. We read the last six months, show the last three by category, and the
 * month-by-month totals.
 *
 * WHAT THIS IS NOT, and the page says so: these are COUNTS, not rates. A busy or central area, or one with a lot of
 * nightlife or shops, records far more crime than a quiet residential one whatever life is like for residents. There is
 * no per-head rate (that needs a population denominator we do not fetch yet). To give a sense of scale the same count is taken around
 * eight points two miles away (N, NE, E ...), by the same method and for the same months, so the page can say whether this area
 * is busier or quieter than its neighbours. That compares like with like (counts), not safety.
 * Coverage: England, Wales and Northern Ireland (not Scotland). The data runs about two months behind.
 */

export const POLICE_BASE = 'https://data.police.uk/api';
const MONTHS_READ = 6;       // monthly totals
const MONTHS_SHOWN = 3;      // category breakdown

export const CATEGORY_LABELS = {
  'anti-social-behaviour': 'Anti-social behaviour',
  'violent-crime': 'Violence and sexual offences',
  'burglary': 'Burglary',
  'vehicle-crime': 'Vehicle crime',
  'theft-from-the-person': 'Theft from the person',
  'other-theft': 'Other theft',
  'shoplifting': 'Shoplifting',
  'robbery': 'Robbery',
  'bicycle-theft': 'Bicycle theft',
  'drugs': 'Drugs',
  'public-order': 'Public order',
  'criminal-damage-arson': 'Criminal damage and arson',
  'possession-of-weapons': 'Possession of weapons',
  'other-crime': 'Other crime',
};
const labelOf = (c) => CATEGORY_LABELS[c] ?? c.replace(/-/g, ' ').replace(/^./, x => x.toUpperCase());

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function monthLabel(ym, withYear = false) {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]}${withYear ? ` ${y}` : ''}`;
}
/** 'YYYY-MM' n months before ym. */
export function monthsBefore(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const idx = y * 12 + (m - 1) - n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

// ── Nearby areas: the same count around eight points two miles away ─────────────────────────────────────────────────────────
export const NEIGHBOUR_MILES = 2;
const DIRECTIONS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const MIN_NEARBY = 3;          // fewer than this and the comparison says nothing: leave it out

/** Eight points on a ring around (lat, lon), clockwise from north. Rounded to 5 decimals so requests are stable. */
export function neighbourPoints(lat, lon, miles = NEIGHBOUR_MILES) {
  const km = miles * 1.609344;
  return DIRECTIONS.map((direction, i) => {
    const b = (i * 45 * Math.PI) / 180;
    return {
      direction,
      lat: Number((lat + (km * Math.cos(b)) / 111.32).toFixed(5)),
      lon: Number((lon + (km * Math.sin(b)) / (111.32 * Math.cos((lat * Math.PI) / 180))).toFixed(5)),
    };
  });
}

/** Runs fn over items, at most `limit` at a time, keeping order. */
async function pool(items, limit, fn) {
  const out = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]); } }));
  return out;
}

/**
 * The same three months' count around each ring point that has homes nearby (a point in a river, the sea or open country
 * is dropped: an empty field is not a "quiet neighbourhood"). A point whose months did not all answer is dropped too.
 * @returns {Promise<null|{areas:{name:string,direction:string,total:number}[]}>} null when fewer than three areas could be compared
 */
export async function fetchNearbyCrime(lat, lon, months, { fetchJson, log = () => {} }) {
  const points = neighbourPoints(lat, lon);
  const found = await pool(points, 4, async (pt) => {
    const geo = await fetchJson(`https://api.postcodes.io/postcodes?lon=${pt.lon}&lat=${pt.lat}&limit=1&radius=1000`);
    const r = geo?.result?.[0];
    if (!r) return null;
    const counts = await Promise.all(months.map(m => fetchJson(`${POLICE_BASE}/crimes-street/all-crime?lat=${pt.lat}&lng=${pt.lon}&date=${m}`)));
    if (counts.some(c => !Array.isArray(c))) return null;
    const ward = r.admin_ward ?? r.parish ?? null, district = r.admin_district ?? null;
    const name = ward && district && ward !== district ? `${ward}, ${district}` : (ward ?? district ?? r.postcode);
    return { name, direction: pt.direction, total: counts.reduce((a, c) => a + c.length, 0) };
  });
  const areas = found.filter(Boolean);
  log('crime_nearby', { points: points.length, compared: areas.length });
  return areas.length >= MIN_NEARBY ? { areas } : null;
}

/**
 * @param {number} lat
 * @param {number} lon
 * @param {{ fetchJson:(url:string)=>Promise<any|null>, log?:Function }} deps  resolves parsed JSON, or null on failure
 * @returns {Promise<null | { status:'ok'|'empty', latest?:string, months:{month:string,total:number}[], categories:Record<string,number>, total:number, monthsShown:string[], failedMonths:string[] }>}
 *   null = the service did not answer usefully (so the page says "could not be retrieved", never "no crime")
 */
export async function fetchCrimeSummary(lat, lon, { fetchJson, log = () => {} }) {
  const updated = await fetchJson(`${POLICE_BASE}/crime-last-updated`);
  const latest = String(updated?.date ?? '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(latest)) { log('crime_fail', { reason: 'no last-updated date' }); return null; }

  const wanted = Array.from({ length: MONTHS_READ }, (_, i) => monthsBefore(latest, i));         // newest first
  const results = await Promise.all(wanted.map(async (month) => {
    const rows = await fetchJson(`${POLICE_BASE}/crimes-street/all-crime?lat=${lat}&lng=${lon}&date=${month}`);
    return { month, rows: Array.isArray(rows) ? rows : null };
  }));
  const ok = results.filter(r => r.rows);
  const failedMonths = results.filter(r => !r.rows).map(r => r.month);
  // A busy area can exceed the API's result cap (it answers with an error): never present a partial picture as complete.
  if (ok.length < MONTHS_SHOWN) { log('crime_fail', { reason: 'too few months', failedMonths }); return null; }

  const shown = ok.slice(0, MONTHS_SHOWN);                                   // the newest months that answered
  const categories = {};
  for (const { rows } of shown) for (const c of rows) categories[c.category] = (categories[c.category] ?? 0) + 1;
  const total = Object.values(categories).reduce((a, b) => a + b, 0);
  const months = [...ok].reverse().map(r => ({ month: r.month, total: r.rows.length }));      // oldest first
  log('crime_ok', { latest, total, months: ok.length, failedMonths });
  const monthsShown = shown.map(r => r.month).reverse();
  // The comparison is extra: if it fails the section still stands without it
  const nearby = total ? await fetchNearbyCrime(lat, lon, monthsShown, { fetchJson, log }).catch((err) => { log('crime_nearby_fail', { reason: String(err?.message ?? err).slice(0, 120) }); return null; }) : null;
  return { status: total ? 'ok' : 'empty', latest, months, categories, total, monthsShown, failedMonths, nearby };
}

const n = (x) => x.toLocaleString('en-GB');
const pct = (x, of) => (of ? `${Math.round((x / of) * 100)}%` : '—');

/** The short "compared with nearby areas" block: the busiest two, here, the quietest two. */
export function nearbyLines(crime, where = 'here') {
  const nb = crime?.nearby;
  if (!nb?.areas?.length) return [];
  const here = { here: true, name: `**Here (${String(where).split(' (')[0]})**`, total: crime.total };      // the bare postcode, even when the intro says "(approximate centre of SE16)"
  const all = [...nb.areas.map(a => ({ ...a, name: `${a.name} (${a.direction})` })), here].sort((a, b) => b.total - a.total || (a.here ? -1 : 1));
  const busier = nb.areas.filter(a => a.total > crime.total).length, quieter = nb.areas.filter(a => a.total < crime.total).length;
  const keep = new Set([...all.slice(0, 2), here, ...all.slice(-2)]);
  const shown = all.filter(a => keep.has(a));
  const vs = (a) => (a.here ? '—' : crime.total ? `${a.total >= crime.total ? '+' : '-'}${Math.abs(Math.round((a.total / crime.total - 1) * 100))}%` : '—');
  const L = [`**Compared with nearby areas.** ${busier} of ${nb.areas.length} nearby areas recorded more crime than here and ${quieter} fewer, over the same months. Same method, centred two miles away:\n`, '| Area | Crimes | Compared with here |', '|---|---:|---:|'];
  for (const a of shown) L.push(`| ${a.name} | ${a.here ? `**${n(a.total)}**` : n(a.total)} | ${vs(a)} |`);
  L.push('', '_Busy town and city centres always look busier, because they have more people passing through than living there. This shows where here sits among its neighbours, not which area is safer._\n');
  return L;
}

/** The B2 section body (markdown). */
export function renderCrimeSection(crime, where = 'the postcode') {
  if (!crime) return '_Crime data could not be retrieved for this area right now. Police UK covers England, Wales and Northern Ireland; check data.police.uk for your street._';
  if (crime.status === 'empty') return `_Police UK recorded no crimes within about a mile of ${where} in ${monthLabel(crime.monthsShown[0])}–${monthLabel(crime.monthsShown.at(-1), true)}. If this is in Scotland, note that Police UK does not cover Scotland._`;

  const entries = Object.entries(crime.categories).sort((a, b) => b[1] - a[1]);
  const top = entries.slice(0, 8);
  const rest = entries.slice(8).reduce((a, [, v]) => a + v, 0);
  const span = `${monthLabel(crime.monthsShown[0])}–${monthLabel(crime.monthsShown.at(-1), true)}`;
  const lines = [`Crimes recorded by the police within about a mile of ${where}, ${span} (${crime.monthsShown.length} months).\n`];
  lines.push('| Category | Crimes | Share |', '|---|---:|---:|');
  for (const [c, v] of top) lines.push(`| ${labelOf(c)} | ${n(v)} | ${pct(v, crime.total)} |`);
  if (rest) lines.push(`| All other categories | ${n(rest)} | ${pct(rest, crime.total)} |`);
  lines.push(`| **All recorded crime** | **${n(crime.total)}** | 100% |`, '');

  const m = crime.months;
  const first = m[0], last = m.at(-1);
  const change = m.length > 1 && first.total ? Math.round(((last.total - first.total) / first.total) * 100) : null;
  lines.push(`Last ${m.length} months, month by month: ${m.map(x => `${monthLabel(x.month)} ${n(x.total)}`).join(' · ')}${change == null ? '' : ` (${change >= 0 ? '+' : ''}${change}% from ${monthLabel(first.month)} to ${monthLabel(last.month)})`}.\n`);
  lines.push(...nearbyLines(crime, where));
  lines.push('_How to read this: these are **counts, not rates**. A busy, central or nightlife area records far more crime than a quiet residential street whatever life is like for the people who live there, and we have no per-head rate. Each crime is placed at the nearest anonymised street point, so a crime counted here may be a mile away. The data runs about two months behind. Source: Police UK (England, Wales and Northern Ireland)._');
  return lines.join('\n');
}

function nearbyFacts(crime) {
  const nb = crime?.nearby;
  if (!nb?.areas?.length) return '';
  const sorted = [...nb.areas].sort((a, b) => b.total - a.total);
  const busier = nb.areas.filter(a => a.total > crime.total).length;
  return ` Nearby areas, measured the same way (shown as part of B2): ${busier} of ${nb.areas.length} recorded more crime than here; busiest ${sorted[0].name} ${sorted[0].total}, quietest ${sorted.at(-1).name} ${sorted.at(-1).total}. You may say where this area sits relative to its neighbours, never that it is safe.`;
}

/** Compact facts for the model, so it cannot invent crime claims. */
export function crimeModelBlock(crime) {
  if (!crime || crime.status !== 'ok') return '\n\n## Crime (Police UK)\nNo crime data was retrieved. Do not make any claim about crime or safety.\n';
  const top = Object.entries(crime.categories).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c, v]) => `${labelOf(c)} ${pct(v, crime.total)}`).join(', ');
  return `\n\n## Crime (Police UK; already shown to the user as section B2)\n${crime.total} crimes recorded within about a mile in ${crime.monthsShown[0]} to ${crime.monthsShown.at(-1)}. Biggest categories: ${top}. These are COUNTS, not rates (busy and central areas record more whatever life is like for residents) and there is no per-head rate: do not call the area safe or unsafe on this alone, and make no other claim about crime.${nearbyFacts(crime)}\n`;
}
