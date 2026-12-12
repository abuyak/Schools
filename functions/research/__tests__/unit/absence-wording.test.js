/** UNIT: the absence section says the TRUE reason a figure is missing (2026-12-12: it blamed "independent schools" for two state academies). */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { renderPartA, computeFlags, absenceUnavailableNote } from '../../govuk.js';

const FIX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/137648.json');
const school = (mutate) => { const s = JSON.parse(fs.readFileSync(FIX, 'utf8')); mutate?.(s); return s; };
const a5 = (s) => renderPartA(s, computeFlags(s)).find(x => /^A5\./.test(x.heading)).body;

describe('A5 Absence & Engagement', () => {
  test('with the school\'s figures it is the table, unchanged', () => {
    const body = a5(school());
    expect(body).toMatch(/\| Overall absence \| 4\.66%? /);
    expect(body).not.toMatch(/not available/i);
  });
  test('a STATE school with no figure says the statistics service does not publish it per school, and never blames independent schools; no table of dashes', () => {
    const body = a5(school(s => { delete s.performance.ABS_25; }));
    expect(body).toMatch(/not available at the moment/);
    expect(body).toMatch(/local authorities and England/);
    expect(body).not.toMatch(/Do not draw/);                     // an instruction for the model is never shown to the reader
    expect(body).not.toMatch(/independent/i);
    expect(body).not.toMatch(/\| — \|/);
    expect(body).toMatch(/6\.6%/);                                     // England for comparison
  });
  test('an INDEPENDENT school says independent schools do not report absence', () => {
    expect(absenceUnavailableNote(true)).toMatch(/Independent schools do not report absence/);
    expect(absenceUnavailableNote(false)).not.toMatch(/Independent schools do not/);
  });
});
