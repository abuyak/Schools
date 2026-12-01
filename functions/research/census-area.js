/**
 * census-area.js — who lives around the postcode, from the 2021 Census via the Nomis API, for B1 "Area Profile".
 *
 * Four tables at LSOA level (a neighbourhood of about 1,500 people, the same level the ethnicity table uses):
 *   TS067 highest qualification (adults 16+) · TS007A age · TS054 tenure · TS045 cars and vans
 * Free, keyless, ~160 ms each, in parallel. This replaces the Crystal Roof qualifications (blocked since TD-001) and adds what a
 * family wants to know: how many children live here, whether people rent or own, whether households have cars.
 *
 * Categories are read by Nomis category CODE (stable) and the label is checked too; the shares must add up to about 100%.
 * If either check fails the figure is left out, never shown wrong. These are a 2021 snapshot of the immediate streets: not the school catchment.
 */

export const NOMIS = 'https://www.nomisweb.co.uk/api/v01/dataset';

const TABLES = {
  qualifications: { id: 'NM_2084_1', dim: 'c2021_hiqual_8' },
  age:            { id: 'NM_2020_1', dim: 'c2021_age_19' },
  tenure:         { id: 'NM_2072_1', dim: 'c2021_tenure_9' },
  cars:           { id: 'NM_2063_1', dim: 'c2021_cars_5' },
};

/** @returns {Map<number,{label:string,pct:number}>} category code -> label and percentage (the "Total" row, code 0, is dropped) */
function rowsOf(data, dim) {
  const out = new Map();
  for (const o of data?.obs ?? []) {
    const code = Number(o[dim]?.value), pct = parseFloat(o.obs_value?.value);
    if (Number.isFinite(code) && Number.isFinite(pct) && code !== 0) out.set(code, { label: String(o[dim]?.description ?? ''), pct });
  }
  return out;
}
const r1 = (x) => Math.round(x * 10) / 10;
/** Sum the given codes, but only if each code's label matches what we expect. null if anything is off. */
function pick(rows, spec) {
  let sum = 0;
  for (const [code, re] of spec) {
    const row = rows.get(code);
    if (!row || !re.test(row.label)) return null;
    sum += row.pct;
  }
  return r1(sum);
}
const sumsToAbout100 = (vals) => vals.every(v => v != null) && Math.abs(vals.reduce((a, b) => a + b, 0) - 100) <= 1.5;

export function parseQualifications(data) {
  const rows = rowsOf(data, TABLES.qualifications.dim);
  const q = {
    noQualifications: pick(rows, [[1, /^no qualifications/i]]),
    level1AndEntry:   pick(rows, [[2, /^level 1/i]]),
    level2:           pick(rows, [[3, /^level 2/i]]),
    apprenticeship:   pick(rows, [[4, /^apprenticeship/i]]),
    level3:           pick(rows, [[5, /^level 3/i]]),
    level4AndAbove:   pick(rows, [[6, /^level 4/i]]),
    other:            pick(rows, [[7, /^other/i]]),
  };
  return sumsToAbout100(Object.values(q)) ? q : null;
}

export function parseAge(data) {
  const rows = rowsOf(data, TABLES.age.dim);
  const aged = /^aged /i;
  const g = (codes) => pick(rows, codes.map(c => [c, aged]));
  const a = {
    under5:   g([1]), age5to14: g([2, 3]), age15to24: g([4, 5]), age25to44: g([6, 7, 8, 9]), age45to64: g([10, 11, 12, 13]), age65plus: g([14, 15, 16, 17, 18]),
  };
  return sumsToAbout100(Object.values(a)) ? a : null;
}

export function parseTenure(data) {
  const rows = rowsOf(data, TABLES.tenure.dim);
  // the subtotal rows (1001-1004) are the clean groups; "lives rent free" (8) is tiny and shown with private renting's neighbour, not hidden
  const t = {
    owned:           pick(rows, [[1001, /^owned$/i]]),
    sharedOwnership: pick(rows, [[1002, /^shared ownership$/i]]),
    socialRented:    pick(rows, [[1003, /^social rented$/i]]),
    privateRented:   pick(rows, [[1004, /^private rented$/i]]),
    rentFree:        pick(rows, [[8, /^lives rent free/i]]),
  };
  return sumsToAbout100(Object.values(t)) ? t : null;
}

export function parseCars(data) {
  const rows = rowsOf(data, TABLES.cars.dim);
  const c = {
    noCar:     pick(rows, [[1, /^no cars/i]]),
    oneCar:    pick(rows, [[2, /^1 car/i]]),
    twoOrMore: pick(rows, [[3, /^2 cars/i], [4, /^3 or more/i]]),
  };
  return sumsToAbout100(Object.values(c)) ? c : null;
}

/**
 * @param {string} geoCode  an LSOA GSS code, e.g. E01004056
 * @param {{ fetchJson:(url:string)=>Promise<any|null> }} deps
 * @returns {Promise<null|{year:2021, geography:'LSOA', code:string, qualifications:object|null, age:object|null, tenure:object|null, cars:object|null}>}
 */
export async function fetchCensusProfile(geoCode, { fetchJson }) {
  if (!geoCode) return null;
  const get = (t) => fetchJson(`${NOMIS}/${t.id}.data.json?geography=${geoCode}&measures=20301&select=${t.dim}_name,obs_value`);
  const [q, a, t, c] = await Promise.all([get(TABLES.qualifications), get(TABLES.age), get(TABLES.tenure), get(TABLES.cars)]);
  const out = { year: 2021, geography: 'LSOA', code: geoCode, qualifications: parseQualifications(q), age: parseAge(a), tenure: parseTenure(t), cars: parseCars(c) };
  return out.qualifications || out.age || out.tenure || out.cars ? out : null;
}

/** The qualifications object the rest of the code reads: this census (LSOA) first, Crystal Roof (output area, blocked) as a fallback. */
export function areaQualifications(area) {
  const c = area?.census?.qualifications;
  if (c) return { ...c, source: 'Census 2021, neighbourhood (LSOA), via Nomis' };
  const cr = area?.crystalRoof?.qualifications;
  return cr ? { ...cr, source: 'Census 2021, output area, via Crystal Roof' } : null;
}

/** B1 rows (markdown lines) for the four tables, each only if its data is there. */
export function renderCensusB1(census) {
  if (!census) return [];
  const L = [];
  const pc = (x) => (x == null ? '—' : `${x}%`);
  if (census.age) {
    const a = census.age;
    L.push('| Age (Census 2021) | % of residents |', '|---|---:|',
      `| Under 5 | ${pc(a.under5)} |`, `| 5 to 14 (school age) | ${pc(a.age5to14)} |`, `| 15 to 24 | ${pc(a.age15to24)} |`,
      `| 25 to 44 | ${pc(a.age25to44)} |`, `| 45 to 64 | ${pc(a.age45to64)} |`, `| 65 and over | ${pc(a.age65plus)} |`, '');
  }
  if (census.qualifications) {
    const q = census.qualifications;
    L.push('| Highest qualification, adults 16+ (Census 2021) | % |', '|---|---:|',
      `| No qualifications | ${pc(q.noQualifications)} |`, `| Level 1 and 2 (up to GCSE) | ${pc(r1(q.level1AndEntry + q.level2))} |`,
      `| Apprenticeship | ${pc(q.apprenticeship)} |`, `| Level 3 (A-level) | ${pc(q.level3)} |`, `| Level 4+ (degree and above) | ${pc(q.level4AndAbove)} |`,
      `| Other | ${pc(q.other)} |`, '');
  }
  if (census.tenure) {
    const t = census.tenure;
    L.push('| Housing, households (Census 2021) | % |', '|---|---:|',
      `| Owned (outright or mortgage) | ${pc(t.owned)} |`, `| Shared ownership | ${pc(t.sharedOwnership)} |`,
      `| Social rented | ${pc(t.socialRented)} |`, `| Private rented | ${pc(t.privateRented)} |`, '');
  }
  if (census.cars) {
    const c = census.cars;
    L.push('| Cars and vans, households (Census 2021) | % |', '|---|---:|',
      `| No car or van | ${pc(c.noCar)} |`, `| 1 car or van | ${pc(c.oneCar)} |`, `| 2 or more | ${pc(c.twoOrMore)} |`, '');
  }
  L.push('_Census 2021, for the neighbourhood around the postcode (an LSOA, about 1,500 people): a 2021 snapshot of the immediate streets, not of any school catchment. Figures are shares of residents or households._', '');
  return L;
}
