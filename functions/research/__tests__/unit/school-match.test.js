/**
 * A school name typed on a phone must resolve to THAT school, or to nothing: never to an unrelated one.
 *
 * Live bug (2026-12-05): "Reigate St Mary’s Primary" (curly apostrophe, as an iPhone types it) plus "What matters to you?
 * = Can middle class fit in?" resolved to "Canley Children's Centre" in Coventry. Two faults: the curly apostrophe broke the
 * name extractor, so the words "Can middle" in the second box were taken for a school name; and the GIAS lookup then took
 * the best of whatever GIAS returned with no check that any word of the name matched.
 */
import { jest } from '@jest/globals';
import { extractSchoolNames, lookupSchoolURN, plainQuotes, withoutMatters, sameWord } from '../../govuk.js';

const tile = (urn, name, la = 'Somewhere', open = true) => `
<li class="gias-result-tile"><h3><a href="/Establishments/Establishment/Details/${urn}">${name}</a></h3>
<dl><dt>Phase / type:</dt><dd>Primary, Community school</dd><dt>Status:</dt><dd>${open ? 'Open' : 'Closed'}</dd>
<dt>Local authority:</dt><dd>${la}</dd><dt>Address:</dt><dd>1 High St, ${la}, AB1 2CD</dd></dl></li>`;

describe('the question text', () => {
  test('curly quotes become plain ones', () => {
    expect(plainQuotes('Reigate St Mary’s Primary ‘x’ “y”')).toBe('Reigate St Mary\'s Primary \'x\' "y"');
  });
  test('the "What matters to me" sentence is not searched for school names', () => {
    expect(withoutMatters('Tell me about Reigate St Mary\'s Primary. What matters to me: Can middle class fit in?'))
      .toBe('Tell me about Reigate St Mary\'s Primary.');
    expect(withoutMatters('Tell me about X School.')).toBe('Tell me about X School.');
  });
});

describe('extractSchoolNames on what the phone sends', () => {
  const realFetch = global.fetch;
  beforeEach(() => { global.fetch = jest.fn().mockRejectedValue(new Error('model unreachable')); });
  afterEach(() => { global.fetch = realFetch; });
  const run = (q) => extractSchoolNames(q, 'prompt_branch_1', 'k', 'https://model.test/v1', 'm');

  test('curly apostrophe + a "what matters" sentence: the school is found, "Can Middle" is not', async () => {
    const names = await run('Tell me about Reigate St Mary’s Primary. What matters to me: Can middle class fit in?');
    expect(names).toEqual(["Reigate St Mary's Primary"]);
  });
  test('words in the "what matters" box never become a school name', async () => {
    const names = await run('Tell me about Fortismere School. What matters to me: Does Upper Sixth Form suit a shy child?');
    expect(names).toEqual(['Fortismere School']);
  });
});

describe('sameWord (a typo is fine, a different word is not)', () => {
  test.each([
    ['mary', "mary's", true], ['marys', "mary's", true], ['mickelfield', 'micklefield', true],
    ['can', 'canley', false], ['reigate', 'canley', false], ['mary', 'marys', true], ['bacon', 'baker', false],
  ])('%s ~ %s = %s', (a, b, expected) => expect(sameWord(a, b)).toBe(expected));
});

describe('lookupSchoolURN never returns an unrelated school', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });
  const gias = (...tiles) => { global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => `<ul>${tiles.join('')}</ul>` }); };

  test('GIAS returns only an open school sharing no word with the name: no match (was: Canley Children\'s Centre)', async () => {
    gias(tile(120637, "Canley Childrens&#39; Centre", 'Coventry'));
    const outcome = {};
    expect(await lookupSchoolURN('Can Middle', [], outcome)).toBeNull();
    expect(outcome.noMatch).toBe(true);
  });
  test('the best of several is chosen only among those that share a word with the name', async () => {
    gias(tile(100000, 'Canley Childrens Centre', 'Coventry'), tile(200000, "St Mary&#39;s Church of England Primary School", 'Surrey', false));
    const r = await lookupSchoolURN("Reigate St Mary's Primary", ['reigate'], {});
    expect(r.urn).toBe('200000');
  });
  test('a misspelling GIAS fuzzy-matched is still accepted', async () => {
    gias(tile(300000, 'Micklefield School', 'Surrey'));
    expect((await lookupSchoolURN('Mickelfield School', [], {})).urn).toBe('300000');
  });
  test('a name made only of school-type words is not filtered (nothing distinctive to compare)', async () => {
    gias(tile(400000, 'Primary Academy', 'Kent'));
    expect((await lookupSchoolURN('Primary School', [], {})).urn).toBe('400000');
  });
  test('the official name comes back with the apostrophe decoded', async () => {
    gias(tile(500000, "St Mary&#39;s Primary School", 'Surrey'));
    expect((await lookupSchoolURN("St Mary's Primary School", [], {})).officialName).toBe("St Mary's Primary School");
  });
});
