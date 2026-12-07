/** web/glossary.js: the hand-written plain-English explanations offered on a tap next to jargon. */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../web');
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(WEB, 'glossary.js'), 'utf8'), sandbox);
const G = sandbox.window.SS_GLOSSARY;

describe('the glossary data', () => {
  test('every term has an id, a name, a pattern and a real explanation; ids are unique', () => {
    expect(G.terms.length).toBeGreaterThanOrEqual(8);
    expect(new Set(G.terms.map(t => t.id)).size).toBe(G.terms.length);
    for (const t of G.terms) {
      expect(t.name.length).toBeGreaterThan(3);
      expect(Object.prototype.toString.call(t.re)).toBe('[object RegExp]');   // (the file runs in its own context, so instanceof would be false)
      expect(t.text.length).toBeGreaterThan(60);
      expect(t.text).not.toMatch(/todo|tbc|xxx/i);
    }
  });
  test('the rating key explains all five ratings the scorecard can show, and says "Mixed" is not "bad"', () => {
    expect(G.ratingKey.map(r => r[0])).toEqual(['Strong', 'Good', 'Mixed', 'Weak', '?']);
    expect(G.ratingKey.find(r => r[0] === 'Mixed')[1]).toMatch(/typical|middling/i);
    expect(G.ratingKey.find(r => r[0] === 'Mixed')[1]).toMatch(/not mean the school is bad/i);
  });
  test('value added says what 0 means and what a range around 0 means', () => {
    const va = G.terms.find(t => t.id === 'va').text;
    expect(va).toMatch(/0 means exactly as expected/);
    expect(va).toMatch(/range around the score includes 0/);
  });
});

describe('which label gets which explanation', () => {
  const id = (label, inTable = false, seen) => G.find(label, inTable, seen)?.id ?? null;
  test.each([
    ['A-level value added', 'va'],
    ['A-level progress (VA) is 0.0', 'va'],
    ['Progress score (VA)', 'va'],
    ['Value-added score (2025 final)', 'va'],
    ['Progress 8 score', 'p8'],                 // not mistaken for value added
    ['Attainment 8 score', 'a8'],
    ['EBacc element', 'ebacc'],
    ['Grade 5+ and 4+ English & Maths', 'em'],
    ['Grade 4+ English and maths', 'em'],
    ['ISI inspection', 'isi'],
    ['The neighbourhood is in IMD decile 7', 'imd'],
    ['Persistent absence (missed 10%+ of sessions)', 'absence'],
  ])('%s -> %s', (label, expected) => { expect(id(label)).toBe(expected); });
  test.each(['Neighbourhood context', 'Higher education', 'Open element', 'English element', 'Pupils on roll', '', undefined])('%s -> nothing', (label) => {
    expect(id(label)).toBeNull();
  });
  test('in a table, terms that the row label already explains are not offered again (deprivation, ISI, absence)', () => {
    expect(id("Deprivation: Index of Multiple Deprivation decile for the school's neighbourhood", true)).toBeNull();
    expect(id('Persistent absence (missed 10%+ of sessions)', true)).toBeNull();
    expect(id('Attainment 8 score', true)).toBe('a8');
  });
  test('each term is offered once per scorecard or table', () => {
    const seen = {};
    expect(id('Attainment 8 score', true, seen)).toBe('a8');
    expect(id('Attainment 8 score (girls)', true, seen)).toBeNull();
    expect(id('Progress 8', true, seen)).toBe('p8');
  });
});
