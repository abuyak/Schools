/** UNIT: school-level attendance from the DfE Find and compare service (attendance.js) and where it shows (feedback ticket 2027-01-02: "you keep saying it's not published"). */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseAttendancePage, attendanceRows, attendanceNamespace, attendancePageUrl, fetchAttendance, attendanceComparison } from '../../attendance.js';
import { renderPartA, computeFlags } from '../../govuk.js';
import { officialLinks } from '../../official-sources.js';

const FIX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');
const PAGE = fs.readFileSync(path.join(FIX, 'attendance-137648.html'), 'utf8');

describe('parseAttendancePage (the real page saved for Redriff, 2024 to 2025)', () => {
  const a = parseAttendancePage(PAGE);
  test('school, local authority and England figures for attendance and persistent absence', () => {
    expect(a).toMatchObject({ academicYear: '2024/25', endYear: 2025, laName: 'Southwark',
      attendance: { school: 95.3, la: 94.7, england: 94.8 },
      persistent: { school: 10.2, la: 14.5, england: 13, pupils: 382, persistentPupils: 39 } });
  });
  test('rows use the old names: overall absence is 100 minus the attendance rate', () => {
    const rows = Object.fromEntries(attendanceRows(a).map(r => [r.variable, r.value]));
    expect(rows).toMatchObject({ PERCTOT: '4.7', PPERSABS10: '10.2', ATT_ABS_LA: '5.3', ATT_ABS_ENG: '5.2', ATT_PERS_LA: '14.5', ATT_PERS_ENG: '13.0', ATT_YEAR: '2024/25', ATT_LA_NAME: 'Southwark' });
    expect(attendanceNamespace(a)).toBe('ABS_25');
  });
  test('anything that is not a school attendance page is null, and never throws', () => {
    for (const html of ['', null, undefined, '<html><h1>There is a problem with the service</h1></html>', '<p>Attendance Meaning School abc%</p>', PAGE.replace(/95\.3%/g, '195.3%')]) expect(parseAttendancePage(html)).toBeNull();
  });
  test('the address needs only the URN', () => {
    expect(attendancePageUrl('137648')).toBe('https://find-compare-schools-colleges.service.gov.uk/school/137648/school/attendance');
  });
  test('fetchAttendance: a page gives figures, a failed fetch gives null', async () => {
    expect((await fetchAttendance('137648', async () => PAGE)).attendance.school).toBe(95.3);
    expect(await fetchAttendance('137648', async () => null)).toBeNull();
    expect(await fetchAttendance('137648', async () => { throw new Error('boom'); })).toBeNull();
  });
});

describe('the Absence section', () => {
  const base = () => JSON.parse(fs.readFileSync(path.join(FIX, '137648.json'), 'utf8'));
  const withAttendance = (s) => { delete s.performance.ABS_25; s.performance.ABS_25 = attendanceRows(parseAttendancePage(PAGE)); return s; };
  const a5 = (s) => renderPartA(s, computeFlags(s)).find(x => /^A5\./.test(x.heading)).body;
  test('with the service figures: school, local authority and England, the year, and the source link', () => {
    const body = a5(withAttendance(base()));
    expect(body).toContain('| Metric (2024/25) | School | Southwark average | England average |');
    expect(body).toMatch(/\| Overall absence \| 4\.7%? \| 5\.3% \| 5\.2% \|/);
    expect(body).toMatch(/\| Persistent absence \(missed 10%\+ of sessions\) \| 10\.2%? \| 14\.5% \| 13\.0% \|/);
    expect(body).toContain('find-compare-schools-colleges.service.gov.uk/school/137648/school/attendance');
    expect(body).toContain('39 of 382 pupils');
    expect(body).not.toMatch(/not available|—\s*\|/);
  });
  test('when the data already has its own absence (the old files) the table is the old one', () => {
    const body = a5(base());
    expect(body).toContain('| Metric | School | National avg |');
  });
  test('a school with no figure at all still says why, truthfully (no table of dashes)', () => {
    const s = base(); delete s.performance.ABS_25;
    const body = a5(s);
    expect(body).toMatch(/could not be found for this school on the DfE's Find and compare service/);
    expect(body).not.toMatch(/independent schools do not/i);
    expect(body).not.toMatch(/Do not draw/);
  });
  test('the source is listed in the answer\'s official sources, only when the figures came from it', () => {
    expect(officialLinks(withAttendance(base())).map(l => l.label)).toContain('DfE Find and compare (school attendance)');
    expect(officialLinks(base()).map(l => l.label)).not.toContain('DfE Find and compare (school attendance)');
  });
  test('attendanceComparison reads nothing from old-style data', () => {
    expect(attendanceComparison(() => null)).toBeNull();
  });
});
