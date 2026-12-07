import { explicitSchoolNames } from '../../index.js';
import { cleanTypedName } from '../../name-match.js';
import { extractSchoolNames } from '../../govuk.js';
import { jest } from '@jest/globals';

describe('explicitSchoolNames (the names the page sends from its own boxes)', () => {
  const B1 = 'prompt_branch_1', B2 = 'prompt_branch_2';
  test('Branch 2 needs two, Branch 1 one; they are trimmed and curly quotes made plain', () => {
    expect(explicitSchoolNames({ schools: ['  Reigate st marys ', 'Reigate parish'] }, B2)).toEqual(['Reigate st marys', 'Reigate parish']);
    expect(explicitSchoolNames({ schools: ['Reigate St Mary’s Primary'] }, B1)).toEqual(["Reigate St Mary's Primary"]);
  });
  test('absent, wrong type, too few, empty or over-long: ignored (null), so the names are found in the text as before', () => {
    for (const bad of [undefined, 'Reigate', {}, [], [''], ['A'], [1, 2], ['x'.repeat(101), 'B']]) expect(explicitSchoolNames({ schools: bad }, B2)).toBeNull();
    expect(explicitSchoolNames({}, B1)).toBeNull();
    expect(explicitSchoolNames({ schools: ['A School'] }, 'prompt_branch_3')).toBeNull();   // only Branch 1 and 2 take names
  });
  test('extra entries are ignored, never trusted', () => {
    expect(explicitSchoolNames({ schools: ['A School', 'B School', 'C School'] }, B2)).toEqual(['A School', 'B School']);
  });
});

describe('why they are sent: the sentence alone can be mis-split (live: "Reigate st marys" and "Reigate parish")', () => {
  const realFetch = global.fetch;
  beforeEach(() => { global.fetch = jest.fn().mockRejectedValue(new Error('model unreachable')); });
  afterEach(() => { global.fetch = realFetch; });
  test('from the sentence alone the two lower-case names are cut short', async () => {
    const names = await extractSchoolNames('Compare Reigate st marys and Reigate parish.', 'prompt_branch_2', 'k', 'https://model.test/v1', 'm');
    expect(names).not.toEqual(['Reigate st marys', 'Reigate parish']);   // documents the fault the explicit names remove
  });
});

describe('a sentence typed into the school name box (live: "Tell me about Fortismere School" was "not found")', () => {
  test.each([
    ['Tell me about Fortismere School', 'Fortismere School'],
    ['tell me about fortismere school', 'fortismere school'],
    ['Can you tell me about Fortismere School?', 'Fortismere School'],
    ['What about Reigate Grammar School', 'Reigate Grammar School'],
    ['How good is Highgate Wood Secondary School?', 'Highgate Wood Secondary School'],
    ['Is Fortismere School any good?', 'Fortismere School'],
    ['Evaluate Redriff Primary School', 'Redriff Primary School'],
    ['Fortismere School', 'Fortismere School'],
    ['Is Hope Academy', 'Hope Academy'],
  ])('%s -> %s', (typed, name) => { expect(cleanTypedName(typed)).toBe(name); });
  test('a school whose own name starts like a request is left alone when nothing is left to strip', () => {
    expect(cleanTypedName('About')).toBe('About');
    expect(cleanTypedName('')).toBe('');
  });
  test('the page-sent names are cleaned the same way', () => {
    expect(explicitSchoolNames({ schools: ['Tell me about Fortismere School'] }, 'prompt_branch_1')).toEqual(['Fortismere School']);
    expect(explicitSchoolNames({ schools: ['Is Reigate School any good?', 'How good is Highgate Wood School'] }, 'prompt_branch_2')).toEqual(['Reigate School', 'Highgate Wood School']);
  });
});
