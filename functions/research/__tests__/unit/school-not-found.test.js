import { schoolNotFoundResult } from '../../index.js';

describe('schoolNotFoundResult', () => {
  test('names what was asked, says no answer was written, and suggests what to try', () => {
    const r = schoolNotFoundResult([{ input: 'Dunsmow School', identity: null, lookupOutcome: {} }]);
    expect(r).toMatchObject({ status: 'school_not_found', reason: 'no_match', title: "I couldn't find that school" });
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
    expect(schoolNotFoundResult([]).summary).toContain('that school');
  });
});
