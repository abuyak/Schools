import { jest } from '@jest/globals';
import { schoolNotFoundResult } from '../../index.js';
import { extractSchoolNames } from '../../govuk.js';

describe('schoolNotFoundResult', () => {
  test('names what was asked, says no answer was written, and suggests what to try', () => {
    const r = schoolNotFoundResult([{ input: 'Dunsmow School', identity: null, lookupOutcome: {} }]);
    expect(r).toMatchObject({ status: 'school_not_found', reason: 'no_match', title: 'School not found' });
    expect(r.summary).toContain('"Dunsmow School"');
    expect(r.summary).toMatch(/guess/);
    expect(r.sections[0].body).toMatch(/town or the postcode/);
  });
  test('a misspelling gets "Did you mean" suggestions from the register (Dunsmow -> Dunmow), offered not picked', () => {
    const r = schoolNotFoundResult([{ input: 'Dunsmow School', identity: null, lookupOutcome: {} }]);
    expect(r.summary).toContain('**Did you mean:**');
    expect(r.summary).toMatch(/- \*\*Dunmow St Mary's Primary School\*\* \(Essex, [A-Z0-9 ]+\)/);
    expect(r.suggestions.map(x => x.name)).toContain("Dunmow St Mary's Primary School");
    expect(r.suggestions.length).toBeLessThanOrEqual(3);
  });
  test('nothing close: no suggestions, and no "Did you mean" line', () => {
    const r = schoolNotFoundResult([{ input: 'Zzqx Vwrp Academy', identity: null, lookupOutcome: {} }]);
    expect(r.suggestions).toEqual([]);
    expect(r.summary).not.toContain('Did you mean');
  });
  test('a register that did not answer is not reported as "no such school"', () => {
    const r = schoolNotFoundResult([{ input: 'X School', lookupOutcome: { fetchFailed: true } }]);
    expect(r.reason).toBe('register_unavailable');
    expect(r.sections).toEqual([]);
  });
  test('markdown or HTML typed in a name cannot be echoed back as markup', () => {
    const r = schoolNotFoundResult([{ input: '<img src=x onerror=1>**[bad](http://e)** School', lookupOutcome: {} }]);
    expect(r.summary).not.toMatch(/[<>\[\]*]/);
  });
  test('no names at all still answers sensibly', () => {
    expect(schoolNotFoundResult([]).summary).toMatch(/^That school could not be matched/);
  });
});

describe('"Did you mean" is built from the School box only, never from "What matters to me"', () => {
  const realFetch = global.fetch;
  beforeEach(() => { global.fetch = jest.fn().mockRejectedValue(new Error('model unreachable')); });
  afterEach(() => { global.fetch = realFetch; });

  test('a school-like misspelling typed in the matters box is not searched for, and nothing is suggested from it', async () => {
    const question = 'Tell me about Zzqx Vwrp Academy. What matters to me: is it like Fortismer School or Dunsmow School?';
    const names = await extractSchoolNames(question, 'prompt_branch_1', 'k', 'https://model.test/v1', 'm');
    expect(names).toEqual(['Zzqx Vwrp Academy']);                                         // only the School box
    const r = schoolNotFoundResult(names.map(n => ({ input: n, identity: null, lookupOutcome: {} })));
    expect(r.suggestions).toEqual([]);
    expect(r.summary).not.toMatch(/Fortismere|Dunmow|Did you mean/);
  });

  test('the misspelt name in the School box still gets suggestions even when the matters box mentions another school', async () => {
    const question = 'Tell me about Fortismer School. What matters to me: Dunsmow School is our other choice';
    const names = await extractSchoolNames(question, 'prompt_branch_1', 'k', 'https://model.test/v1', 'm');
    expect(names).toEqual(['Fortismer School']);
    const r = schoolNotFoundResult(names.map(n => ({ input: n, identity: null, lookupOutcome: {} })));
    expect(r.suggestions.map(x => x.name)).toEqual(['Fortismere School']);
    expect(r.summary).not.toMatch(/Dunmow/);
  });
});
