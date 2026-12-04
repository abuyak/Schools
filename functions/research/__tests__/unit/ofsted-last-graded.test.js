// When the latest Ofsted inspection is ungraded (a visit, or a Nov-2025 report card), the answer also shows the latest GRADED one.
// The grade is read from the earlier inspection's report, because the provider page's timeline no longer prints it (seen 2026-12-04).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseOfstedTimeline, earlierGradedCandidates, overallFromReportGrades, lastGradedLine, renderPartA, computeFlags, buildSlimBlock } from '../../govuk.js';

const fixture = (urn) => JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', `${urn}.json`), 'utf8'));
const LAST = { overall: 'Good', date: '24 March 2022', reportUrl: 'https://files.ofsted.gov.uk/v1/file/50184328' };

// the real markup of the timeline (Latymer School, URN 102055), shortened
const li = (date, title, file, pub) => `<li class="timeline__day        ">
  <div class="event"><span class="event__title heading--sub"><a class="publication-link" target="_blank" href="https://files.ofsted.gov.uk/v1/file/${file}"><time>${date}</time>: ${title}: (<span class="filetype">PDF</span>) <span class="nonvisual">${title}, PDF - ${pub}</span></a><div>Published on <time>${pub}</time></div></span></div></li>`;
const HTML = `<ul>${li('15 April 2026', 'School inspection', 50303724, '08 June 2026')}${li('24 March 2022', 'School inspection', 50184328, '24 May 2022')}${li('01 February 2012', 'Curriculum and development visit', 1, '03 March 2012')}${li('25 January 2008', 'Full inspection', 2, '13 February 2008')}${li('07 January 2011', 'Interim assessment', 3, '12 May 2011')}</ul>`;

describe('Ofsted timeline and the latest graded inspection', () => {
  test('the timeline is read newest first with date, kind and report', () => {
    const t = parseOfstedTimeline(HTML);
    expect(t[0]).toEqual({ title: 'School inspection', date: '15 April 2026', url: 'https://files.ofsted.gov.uk/v1/file/50303724' });
    expect(t.map(e => e.title)).toEqual(['School inspection', 'School inspection', 'Curriculum and development visit', 'Full inspection', 'Interim assessment']);
  });

  test('earlier candidates skip the latest, visits and interim assessments, and are capped', () => {
    const t = parseOfstedTimeline(HTML);
    const c = earlierGradedCandidates(t, { url: t[0].url, date: t[0].date });
    expect(c.map(e => e.date)).toEqual(['24 March 2022', '25 January 2008']);
    expect(earlierGradedCandidates(t, t[0], 1).map(e => e.date)).toEqual(['24 March 2022']);
    expect(earlierGradedCandidates([], t[0])).toEqual([]);
    expect(earlierGradedCandidates(null, null)).toEqual([]);
  });

  test('the overall grade comes from the report, in the wording the page uses; no overall (a report card) gives null', () => {
    expect(overallFromReportGrades({ 'overall effectiveness': 'Good' })).toBe('Good');
    expect(overallFromReportGrades({ 'overall effectiveness': 'Requires Improvement' })).toBe('Requires improvement');
    expect(overallFromReportGrades({ 'overall effectiveness': 'OUTSTANDING' })).toBe('Outstanding');
    expect(overallFromReportGrades({ 'quality of education': 'Good' })).toBeNull();
    expect(overallFromReportGrades(null)).toBeNull();
  });

  test('the line says what the school last had and when, with the report; nothing without one', () => {
    expect(lastGradedLine({ lastGraded: { overall: 'Good', date: '24 March 2022', reportUrl: 'https://files.ofsted.gov.uk/v1/file/50184328' } }))
      .toBe('Latest graded inspection: **Good** (24 March 2022) — [report](https://files.ofsted.gov.uk/v1/file/50184328)');
    expect(lastGradedLine({ lastGraded: null })).toBe('');
    expect(lastGradedLine(null)).toBe('');
  });

  // seen live 2026-12-04: the data was fetched but the Part A table did not show it (the line had been added to the independent-school branch)
  test('Part A (A2) of a STATE school shows the latest graded inspection under the ungraded one; the model block has it too', () => {
    const school = fixture(102055);
    expect(school.identity?.isIndependent).toBeFalsy();
    school.ofsted = { ...school.ofsted, overall: 'Ungraded inspection', lastGraded: LAST };
    const a2 = renderPartA(school, computeFlags(school)).find(x => /^A2\./.test(x.heading));
    expect(a2.body).toContain('Inspection date:');
    expect(a2.body).toContain('Latest graded inspection: **Good** (24 March 2022)');
    expect(a2.body).toContain('| Overall | Ungraded inspection |');
    expect(buildSlimBlock(school)).toContain('Latest graded inspection: **Good** (24 March 2022)');
  });

  test('nothing is added when there is no earlier graded inspection (state) or for an independent school', () => {
    const school = fixture(102055);
    school.ofsted = { ...school.ofsted, lastGraded: null };
    expect(renderPartA(school, computeFlags(school)).find(x => /^A2\./.test(x.heading)).body).not.toContain('Latest graded');
    const ind = fixture(125357);
    expect(renderPartA(ind, computeFlags(ind)).find(x => /^A2\./.test(x.heading)).body).not.toContain('Latest graded');
  });
});
