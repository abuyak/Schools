/**
 * ACCEPTANCE: a school name that matches nothing but is plainly a misspelling of one school is corrected (feedback ticket: "redriff primaery
 * school" was "not resolved despite the fact this typo is obvious"). The answer says what it did; an unsure match is still only offered.
 */
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { gunzipSync } from 'zlib';
import { runScenario } from '../support/run-scenario.js';
import { flagTest } from '../support/flag-test.js';
import { loadCassette, DEFAULT_STUBS } from '../support/http-replay.js';

const SLOW = 120_000;

// The register's search page is not recorded for a MISSPELT name or for the corrected one, so those two searches are answered here from recorded pages:
// the "no results" page recorded for an unknown name, and the page recorded for a search that finds Redriff.
const HTTP_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'http');
const recordedSearch = (cassette, textFragment) => {
  const e = loadCassette(cassette).manifest.entries.find(x => x.url.includes('Establishments/Search') && x.url.includes(textFragment) && x.blob);
  return gunzipSync(readFileSync(join(HTTP_DIR, 'blobs', `${e.blob}.gz`))).toString('utf8');
};
const GIAS = 'get-information-schools.service.gov.uk';
const stubs = [
  ...DEFAULT_STUBS,
  { host: GIAS, match: 'Text=redriff%20primaery', status: 200, type: 'text/html', body: recordedSearch('b1-unknown-school', 'Zzqx%20Vwrp&') },
  { host: GIAS, match: 'Text=Redriff%20Primary%2C', status: 200, type: 'text/html', body: recordedSearch('b1-redriff-primary', 'Redriff%20Primary%20School') },
];
const OFFICIAL = 'Redriff Primary, City of London Academy';
const typo1 = { question: 'Tell me about redriff primaery school.', schools: ['redriff primaery school'] };
const typo2 = { question: 'Compare redriff primaery school and Reigate School.', schools: ['redriff primaery school', 'Reigate School'] };

describe('Branch 1', () => {
  flagTest('branch.1.name_autocorrect', 'on', 'a plain misspelling is looked up under the school it means, and the summary says so', async () => {
    const r = await runScenario('b1-redriff-primary', { bodyExtras: typo1, stubs });
    expect(r.body.status).toBe('completed');
    expect(r.body.summary).toMatch(new RegExp(`^Showing results for \\*\\*${OFFICIAL}\\*\\*\\. You typed "redriff primaery school"\\.`));
    expect(r.body.sections.map(s => s.heading)).toContain('A2. Inspection Outcomes');          // the school's data is there
    expect(r.logs.some(l => l.event === 'name_autocorrect')).toBe(true);
    expect(r.modelPayloads[0].input).toContain(OFFICIAL);                                      // the model is asked about the corrected name
    expect(r.modelPayloads[0].input).not.toMatch(/primaery/);
  }, SLOW);

  flagTest('branch.1.name_autocorrect', 'off', 'the old behaviour: "School not found", a did-you-mean list, no model call', async () => {
    const r = await runScenario('b1-redriff-primary', { bodyExtras: typo1, stubs, env: { FEATURES: 'branch.1.name_autocorrect:off' } });
    expect(r.body.status).toBe('school_not_found');
    expect(r.body.suggestions.map(x => x.name)).toContain(OFFICIAL);
    expect(r.modelPayloads).toHaveLength(0);
  }, SLOW);

  test('a correctly spelt name is never touched: no note, no correction logged', async () => {
    const r = await runScenario('b1-redriff-primary');
    expect(r.body.summary).not.toMatch(/Showing results for/);
    expect(r.logs.some(l => l.event === 'name_autocorrect')).toBe(false);
  }, SLOW);

  test('a name that is nothing like any school is still "School not found" (nothing is invented)', async () => {
    const r = await runScenario('b1-unknown-school');
    expect(r.body.status).toBe('school_not_found');
    expect(r.logs.some(l => l.event === 'name_autocorrect')).toBe(false);
  }, SLOW);
});

describe('Branch 2', () => {
  flagTest('branch.2.name_autocorrect', 'on', 'the misspelt school of two is corrected and the comparison has both columns', async () => {
    const r = await runScenario('b2-redriff-vs-reigate', { bodyExtras: typo2, stubs });
    expect(r.body.status).toBe('completed');
    expect(r.body.summary).toMatch(new RegExp(`^Showing results for \\*\\*${OFFICIAL}\\*\\*`));
    expect(r.logs.some(l => l.event === 'name_autocorrect')).toBe(true);
    expect(r.modelPayloads[0].input).not.toMatch(/primaery/);
  }, SLOW);

  flagTest('branch.2.name_autocorrect', 'off', 'no correction: the comparison is made as before, with that school unmatched', async () => {
    const r = await runScenario('b2-redriff-vs-reigate', { bodyExtras: typo2, stubs, env: { FEATURES: 'branch.2.name_autocorrect:off' } });
    expect(r.body.summary ?? '').not.toMatch(/Showing results for/);
    expect(r.logs.some(l => l.event === 'name_autocorrect')).toBe(false);
  }, SLOW);
});
