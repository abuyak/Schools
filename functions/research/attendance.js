/**
 * attendance.js: school-level attendance from the DfE "Find and compare school and college profiles" service.
 *
 * Why: the move to the DfE's new statistics API (api.education.gov.uk) lost school-level absence (its absence data sets are local authority,
 * regional and national only), so every state school's Absence section was empty. The owner found that the new Find and compare service
 * publishes it per school (feedback ticket, 2027-01-02: Redriff Primary has attendance on .../school/137648/.../attendance). The page is
 * rendered on the server (no JavaScript needed) and says, for the previous academic year:
 *   Attendance: School 95.3%, <Local authority> average for schools of this type 94.7%, England average for schools of this type 94.8%
 *   Persistent absence: School 10.2% (out of 382 pupils, 39 were persistently absent), the same two averages.
 * The address works with any name in the middle, so the URN is enough.
 *
 * What is stored for the rest of the code is the OLD shape, so nothing else needed to change: PERCTOT (overall absence %, 100 minus the attendance
 * rate) and PPERSABS10 (persistent absence %), plus the comparators (ATT_*) that the Absence section and the model's data block prefer when present.
 * Independent schools do not report absence: they are not asked.
 */

/** The page for a school (the name in the middle is ignored by the service). */
export const attendancePageUrl = (urn) => `https://find-compare-schools-colleges.service.gov.uk/school/${urn}/school/attendance`;

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#x27;': "'", '&nbsp;': ' ', '&rsquo;': "'", '&lsquo;': "'", '&ndash;': '-' };

/** The visible text of a page: scripts, styles and tags removed, entities decoded, whitespace collapsed. */
function pageText(html) {
  return String(html ?? '')
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(?:amp|lt|gt|quot|#39|#x27|nbsp|rsquo|lsquo|ndash);/g, (m) => ENTITIES[m])
    .replace(/\s+/g, ' ')
    .trim();
}

const pct = (s) => { const n = parseFloat(s); return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null; };

/** The numbers in one of the page's two tables: the school, the local authority average and the England average. */
function readTable(block) {
  const school = pct(/\bSchool (\d+(?:\.\d+)?)%/.exec(block)?.[1]);
  let la = null, laName = null, england = null;
  for (const m of block.matchAll(/([A-Z][A-Za-z ,'&.()-]*?) average for schools of this type (\d+(?:\.\d+)?)%/g)) {
    const who = m[1].trim().replace(/^.*\b(?:Meaning|Attendance|absence)\b\s+/i, '');
    if (/^England$/i.test(who)) england = pct(m[2]);
    else if (la == null) { la = pct(m[2]); laName = who; }
  }
  return { school, la, laName, england };
}

/**
 * @param {string} html  the attendance page
 * @returns {{academicYear: string, attendance: {school:number, la:number|null, england:number|null}, persistent: {school:number|null, la:number|null, england:number|null, pupils:number|null, persistentPupils:number|null}, laName: string|null} | null}
 *          null when the page has no attendance figure for the school (a school too new or too small, an error page, a changed layout)
 */
export function parseAttendancePage(html) {
  const text = pageText(html);
  const a = text.indexOf('Attendance Meaning');
  if (a < 0) return null;
  const p = text.indexOf('Persistent absence Meaning', a);
  const attendance = readTable(text.slice(a, p > a ? p : undefined));
  if (attendance.school == null) return null;
  const persistent = p > a ? readTable(text.slice(p)) : { school: null, la: null, england: null };
  const counts = /Out of (\d[\d,]*) pupils, (\d[\d,]*) (?:were|was) persistently absent/.exec(text);
  const year = /for the (\d{4}) to (\d{4}) academic year/.exec(text);
  return {
    academicYear: year ? `${year[1]}/${year[2].slice(2)}` : null,
    endYear: year ? Number(year[2]) : null,
    laName: attendance.laName ?? persistent.laName ?? null,
    attendance: { school: attendance.school, la: attendance.la, england: attendance.england },
    persistent: { school: persistent.school, la: persistent.la, england: persistent.england, pupils: counts ? Number(counts[1].replace(/,/g, '')) : null, persistentPupils: counts ? Number(counts[2].replace(/,/g, '')) : null },
  };
}

const oneDp = (n) => (Math.round(n * 10) / 10).toFixed(1);

/**
 * The rows in the shape the rest of govuk.js reads (variable, value, description), under the namespace ABS_<two-digit year>.
 * Overall absence is 100 minus the attendance rate (the service publishes the attendance rate).
 */
export function attendanceRows(att) {
  if (!att) return [];
  const rows = [{ variable: 'PERCTOT', value: oneDp(100 - att.attendance.school), description: 'Percentage of overall absence (100 minus the attendance rate)' }];
  if (att.persistent.school != null) rows.push({ variable: 'PPERSABS10', value: oneDp(att.persistent.school), description: 'Percentage of pupils who are persistently absent' });
  const add = (variable, value, description) => { if (value != null && value !== '') rows.push({ variable, value: String(value), description }); };
  add('ATT_YEAR', att.academicYear, 'Academic year of the attendance figures');
  add('ATT_LA_NAME', att.laName, 'Local authority the averages are for');
  add('ATT_ABS_LA', att.attendance.la != null ? oneDp(100 - att.attendance.la) : null, 'Overall absence: local authority average for schools of this type');
  add('ATT_ABS_ENG', att.attendance.england != null ? oneDp(100 - att.attendance.england) : null, 'Overall absence: England average for schools of this type');
  add('ATT_PERS_LA', att.persistent.la != null ? oneDp(att.persistent.la) : null, 'Persistent absence: local authority average for schools of this type');
  add('ATT_PERS_ENG', att.persistent.england != null ? oneDp(att.persistent.england) : null, 'Persistent absence: England average for schools of this type');
  add('ATT_PUPILS', att.persistent.pupils, 'Pupils counted for persistent absence');
  add('ATT_PERSISTENT_PUPILS', att.persistent.persistentPupils, 'Pupils who were persistently absent');
  return rows;
}

/** The namespace name the rows go under, e.g. ABS_25 for 2024/25 (the same naming as the old DfE files). */
export const attendanceNamespace = (att) => `ABS_${String(att?.endYear ?? new Date().getFullYear()).slice(-2)}`;

/**
 * Fetches and parses a school's attendance page. Never throws: any failure is null.
 * @param {string} urn
 * @param {(url:string)=>Promise<string|null>} fetchText  govuk.js's fetch helper (browser user agent, retries)
 */
export async function fetchAttendance(urn, fetchText) {
  try {
    const html = await fetchText(attendancePageUrl(urn));
    return html ? parseAttendancePage(html) : null;
  } catch {
    return null;
  }
}

/** The comparators for the Absence section, read through `get(variable)` (a school's value lookup), or null when the service figures are not there. */
export function attendanceComparison(get) {
  const year = get('ATT_YEAR');
  if (!year) return null;
  return {
    year, laName: get('ATT_LA_NAME'),
    absLa: get('ATT_ABS_LA'), absEng: get('ATT_ABS_ENG'), persLa: get('ATT_PERS_LA'), persEng: get('ATT_PERS_ENG'),
    pupils: get('ATT_PUPILS'), persistentPupils: get('ATT_PERSISTENT_PUPILS'),
  };
}
