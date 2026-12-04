/**
 * Branch 3: the computed, critical reading of the school table (assessArea / areaScorecard / realityCheck), and lifting
 * "Child fit" out of the shortlist table. Born from a live SE16 result whose headline said the secondary offer was
 * "good" over a table where only one open-access secondary school was well evidenced and Good.
 */
import { restrictionsOf, assessArea, areaScorecard, realityCheck, liftChildFitOut, splitStrengthsWeaknesses, REACHABLE_MINUTES } from '../../area-schools.js';

/** A row as buildAreaSchoolRows makes it: only what the assessment reads. */
const row = (name, group, minutes, overall, { basis = 'both', insp = 'overall', gender = 'Mixed', admissions = 'Non-selective' } = {}) => ({
  urn: name, name, group, label: group, walk: { miles: minutes / 22, minutes }, straightMi: minutes / 22, gender, admissions,
  restrictions: restrictionsOf({ name, gender, admissions }),
  ofsted: overall ? { basis: insp, text: '' } : null, bands: overall ? { overall, basis } : {},
});

// The state schools of the pasted SE16 result (33 schools within a mile; 29 state). Walking minutes, bands and evidence as shown.
const SE16 = [
  row('Southwark Park Primary School', 'primary', 5, 'strong'), row('Albion Primary School', 'primary', 9, 'good'),
  row('Rotherhithe Primary School', 'primary', 11, 'strong', { basis: 'results only', insp: 'ungraded' }),
  row('Riverside Primary School', 'primary', 12, 'strong'), row('St Joseph\'s Catholic Primary School', 'primary', 18, 'good', { basis: 'results only', insp: 'ungraded' }),
  row('St John\'s Roman Catholic Primary School', 'primary', 20, 'strong', { insp: 'areas' }), row('Ilderton Primary School', 'primary', 22, 'strong', { insp: 'areas' }),
  row('John Keats Primary School', 'primary', 24, 'mixed'), row('Twin Oaks Primary School', 'primary', 24, 'weak', { basis: 'results only', insp: 'ungraded' }),
  row('Redriff Primary, City of London Academy', 'primary', 25, 'strong'), row('Phoenix Primary School', 'primary', 26, 'strong', { insp: 'areas' }),
  // secondary: 6 within a mile
  row('The Charter School Bermondsey', 'secondary', 13, 'weak', { basis: 'results only', insp: 'ungraded' }),
  row('St Michael\'s Catholic College', 'secondary', 15, 'strong', { insp: 'areas' }),
  row('Bacon\'s College', 'secondary', 20, 'good'),
  row('Harris Academy Bermondsey', 'secondary', 22, 'strong', { insp: 'areas', gender: 'Girls' }),
  row('City of London Academy (Southwark)', 'secondary', 22, 'strong', { basis: 'results only', insp: 'ungraded' }),
  { ...row('Mulberry Academy London Dock', 'secondary', 48, null) },
];

describe('who can realistically get in', () => {
  test.each([
    ['St Michael\'s Catholic College', 'Mixed', 'Non-selective', ['faith']],
    ['Peter Hills with St Mary\'s and St Paul\'s CofE Primary School', 'Mixed', 'Non-selective', ['faith']],
    ['Boutcher Church of England Primary School', 'Mixed', 'Non-selective', ['faith']],
    ['Harris Academy Bermondsey', 'Girls', 'Non-selective', ['girls only']],
    ['Marathon Science School', 'Boys', 'Not applicable', ['boys only']],
    ['A Grammar School', 'Mixed', 'Selective', ['selective']],
    ['Bacon\'s College', 'Mixed', 'Non-selective', []],
    ['Southwark Park Primary School', 'Mixed', 'Not applicable', []],
  ])('%s', (name, gender, admissions, want) => expect(restrictionsOf({ name, gender, admissions })).toEqual(want));
});

describe('the pasted SE16 case: what a critical reader sees', () => {
  const a = assessArea(SE16);

  test('primary depth really is strong: several open-access primaries are Strong/Good on BOTH measures within a short walk', () => {
    expect(a.primary.open.map(r => r.name)).toEqual(expect.arrayContaining(['Southwark Park Primary School', 'Albion Primary School', 'Riverside Primary School']));
    expect(a.primary.rating).toBe('strong');
  });
  test('secondary depth is MIXED, not "good": only Bacon\'s College is open-access, Good and well evidenced', () => {
    expect(a.secondary.open.map(r => r.name)).toEqual(['Bacon\'s College']);
    expect(a.secondary.rating).toBe('mixed');
  });
  test('the strongest-looking secondary schools are restricted (faith, girls only) and are named as such', () => {
    expect(a.secondary.restricted.map(r => `${r.name}: ${r.restrictions}`)).toEqual(expect.arrayContaining(['St Michael\'s Catholic College: faith', 'Harris Academy Bermondsey: girls only']));
  });
  test('access realism is MIXED: half the good secondary schools are closed to a typical child', () => {
    expect(a.openShare).toBe(0.5);
    expect(a.access).toBe('mixed');
  });
  test('the weak local secondary is not hidden', () => {
    expect(a.secondary.weak.map(r => r.name)).toContain('The Charter School Bermondsey');
  });
  test('evidence quality is poor: under half the state schools have a graded inspection from the last six years', () => {
    expect(a.evidenceShare).toBeLessThan(0.75);
    expect(['mixed', 'weak']).toContain(a.evidence);
  });

  test('the reality check says all of this in plain words', () => {
    const t = realityCheck(a);
    expect(t).toMatch(/For secondary the picture is thinner: 1 of 6 state secondaries within a mile \(Bacon's College\) meet the same test/);
    expect(t).toMatch(/City of London Academy \(Southwark\) looks good on results alone, without a current graded inspection/);
    expect(t).toMatch(/restricted: St Michael's Catholic College \(faith\); Harris Academy Bermondsey \(girls only\)/);
    expect(t).toMatch(/The Charter School Bermondsey is banded Mixed or Weak/);
    expect(t).toMatch(/results are attainment, not progress/);
    expect(t).toMatch(/Check admissions rules and visit/);
  });

  test('the scorecard is computed: same shape the page draws, notes carry the numbers, secondary is not rated good', () => {
    const sc = areaScorecard(a);
    expect(sc.map(x => x.dimension)).toEqual(['State primary depth', 'State secondary depth', 'Schools with entry criteria', 'Access realism (secondary)', 'Evidence quality', 'Private options']);
    expect(sc.every(x => (x.dimension === 'Schools with entry criteria' ? ['unknown'] : ['strong', 'good', 'mixed', 'weak']).includes(x.rating) && x.note.length > 20)).toBe(true);
    const sec = sc.find(x => x.dimension === 'State secondary depth');
    expect(sec.rating).toBe('mixed');
    expect(sec.note).toMatch(/Only 1 of 6 state secondary schools/);
    expect(sec.note).toMatch(/St Michael's Catholic College: faith/);
  });
});

describe('the rules are even-handed: a genuinely good area is rated good', () => {
  const GOOD = [
    ...['A', 'B', 'C', 'D'].map(n => row(`${n} Primary`, 'primary', 8, 'strong')),
    ...['E', 'F', 'G'].map(n => row(`${n} Academy`, 'secondary', 15, 'strong')),
  ];
  test('three open-access, well-evidenced secondaries → strong depth, strong access', () => {
    const a = assessArea(GOOD);
    expect([a.primary.rating, a.secondary.rating, a.access]).toEqual(['strong', 'strong', 'strong']);
    expect(a.evidence).toBe('good');
  });
  test('no state secondary at all is said plainly', () => {
    const a = assessArea(GOOD.filter(r => r.group === 'primary'));
    expect(realityCheck(a)).toContain('There is no state secondary school within a mile.');
    expect(areaScorecard(a).find(x => x.dimension === 'State secondary depth').note).toBe('No state secondary school within a mile.');
  });
  test('a school further than the walking limit does not count as local', () => {
    const far = [row('Far Academy', 'secondary', REACHABLE_MINUTES + 1, 'strong')];
    expect(assessArea(far).secondary.open).toEqual([]);
  });
  test('one independent school is "weak" private choice; four is "good"', () => {
    const ind = (n) => ({ ...row(`Ind ${n}`, 'independent', 10, null) });
    expect(assessArea([ind(1)]).private).toBe('weak');
    expect(assessArea([ind(1), ind(2), ind(3), ind(4)]).private).toBe('good');
  });
});

describe('"Child fit" is a comment about the child, not a school: it comes out of the table', () => {
  const table = '| School | Academic | Access | Fit | Watch-out | Flag |\n|---|---|---|---|---|---|\n| Bacon\'s College | Good | Admissions not checked | Mainstream | none found | 🟡 |';
  test('a Child fit row becomes its own line after the table', () => {
    const body = `${table}\n| Child fit | — | — | If your child needs a quieter route, start with the nearby primaries. | — | 🟡 |`;
    const out = liftChildFitOut(body);
    expect(out).toBe(`${table}\n\n**Child fit:** If your child needs a quieter route, start with the nearby primaries.`);
    expect(out.split('\n').filter(l => l.startsWith('|')).length).toBe(3);            // header, separator, one school
  });
  test('case and spacing do not matter; the longest cell is the text, flags and dashes are dropped', () => {
    const out = liftChildFitOut(`${table}\n|  child fit  | - | 🟢 | Short | Quiet pupils do better where classes are small. | — |`);
    expect(out).toMatch(/\*\*Child fit:\*\* Quiet pupils do better where classes are small\.$/);
  });
  test('no Child fit row → body untouched; a row with no text is simply removed', () => {
    expect(liftChildFitOut(table)).toBe(table);
    expect(liftChildFitOut(`${table}\n| Child fit | — | — | — | — | — |`)).toBe(table);
  });
  test('only the Child fit row is removed: school rows with "child" in their text stay', () => {
    const body = `${table}\n| Kind School | Good | Open | Suits a child who needs support | none | 🟡 |\n| Child fit | — | — | Text. | — | — |`;
    const out = liftChildFitOut(body);
    expect(out).toContain('| Kind School |');
    expect(out).toMatch(/\*\*Child fit:\*\* Text\.$/);
  });
});


describe('Child fit: every way the model puts it inside the table', () => {
  const HEAD = '| School | Academic | Access | Fit | Watch-out | Flag |\n|---|---|---|---|---|---|\n| Southwark Park | Strong | Not checked | Primary | None | 🟢 |';
  const LAST = "| Bacon's College | Good | Not checked | Secondary | Decent but not standout | 🟡 |";
  const TEXT = 'For a typical child needing an open-access state place, primary is the strongest part of this area.';
  const wantEnd = `${LAST}\n\n**Child fit:** ${TEXT}`;

  test('shape 2, as it was live: run onto the END OF THE LAST ROW', () => {
    const out = liftChildFitOut(`${HEAD}\n${LAST} **Child fit:** ${TEXT}`);
    expect(out.endsWith(wantEnd)).toBe(true);
    expect(out.split('\n').filter(l => l.startsWith('|')).every(l => l.trim().endsWith('|'))).toBe(true);     // the table has no stray text after a pipe
    expect(out).not.toMatch(/\| \*\*Child fit/);
  });
  test('shape 2 with a plain "Child fit:" instead of the bold one', () => {
    expect(liftChildFitOut(`${HEAD}\n${LAST} Child fit: ${TEXT}`).endsWith(wantEnd)).toBe(true);
  });
  test('shape 3: a Child fit line DIRECTLY under the table gets a blank line, so markdown does not read it as another row', () => {
    const out = liftChildFitOut(`${HEAD}\n${LAST}\n**Child fit:** ${TEXT}`);
    expect(out.endsWith(wantEnd)).toBe(true);
  });
  test('shape 1 still works: a Child fit ROW is lifted out and its text kept', () => {
    const out = liftChildFitOut(`${HEAD}\n${LAST}\n| Child fit | — | — | ${TEXT} | — | 🟡 |`);
    expect(out.endsWith(wantEnd)).toBe(true);
  });
  test('already right (blank line, bold label) is left exactly as it was; no Child fit at all is left alone', () => {
    const good = `${HEAD}\n${LAST}\n\n**Child fit:** ${TEXT}`;
    expect(liftChildFitOut(good)).toBe(good);
    expect(liftChildFitOut(`${HEAD}\n${LAST}`)).toBe(`${HEAD}\n${LAST}`);
  });
  test('a school whose name contains the words "child fit" in a CELL is not cut apart', () => {
    const row = '| Child Fit Academy | Good | Not checked | Secondary | none | 🟡 |';
    expect(liftChildFitOut(`${HEAD}\n${row}`)).toBe(`${HEAD}\n${row}`);
  });
});

describe('A4: "Weaknesses:" starts its own line', () => {
  test('run onto the end of the last strengths bullet (as it was live) → a blank line and a line of its own', () => {
    const out = splitStrengthsWeaknesses('Strengths:\n- one.\n- Transport is practical enough. Weaknesses:\n- Secondary depth.');
    expect(out).toBe('Strengths:\n- one.\n- Transport is practical enough.\n\nWeaknesses:\n- Secondary depth.');
  });
  test('bold heading too, and a heading already on its own line is untouched', () => {
    expect(splitStrengthsWeaknesses('- a. **Weaknesses:**\n- b')).toBe('- a.\n\n**Weaknesses:**\n- b');
    const ok = 'Strengths:\n- a\n\nWeaknesses:\n- b';
    expect(splitStrengthsWeaknesses(ok)).toBe(ok);
  });
  test('the word "weaknesses" inside a sentence is not touched', () => {
    const s = '- The area has few weaknesses: mostly secondary.';
    expect(splitStrengthsWeaknesses(s)).toBe(s);
  });
});

describe('schools with entry criteria are not invisible (Kingston: Tiffin School, selective, read as "Weak" secondary depth)', () => {
  const kingston = [
    row('King Athelstan Primary', 'primary', 10, 'strong'),
    row('Hollyfield', 'secondary', 21, 'mixed'),
    row('Tiffin School', 'secondary', 13, 'strong', { gender: 'Boys', admissions: 'Selective' }),
  ];
  test('assessArea lists the Strong or Good schools that have entry criteria, once each', () => {
    const a = assessArea(kingston);
    expect(a.restrictedAll.map(r => r.name)).toEqual(['Tiffin School']);
    expect(a.restrictedAll[0].restrictions.length).toBeGreaterThan(0);
    const allThrough = [row('Both Phases', 'all-through', 8, 'good', { admissions: 'Selective' })];
    expect(assessArea(allThrough).restrictedAll.map(r => r.name)).toEqual(['Both Phases']);        // in both phases, listed once
  });
  test('the scorecard gets a row for them, next to the "open to any child" depth rows, which are unchanged', () => {
    const sc = areaScorecard(assessArea(kingston));
    expect(sc.map(x => x.dimension)).toEqual(['State primary depth', 'State secondary depth', 'Schools with entry criteria', 'Access realism (secondary)', 'Evidence quality', 'Private options']);
    const row_ = sc.find(x => x.dimension === 'Schools with entry criteria');
    expect(row_.note).toMatch(/^1 Strong or Good state school within a 25-minute walk has entry criteria \(Tiffin School: /);
    expect(row_.rating).toBe('unknown');                                                          // not rated: it depends on the child
    expect(row_.note).toMatch(/not counted as open to any child above, and this row is not rated/);
    expect(sc.find(x => x.dimension === 'State secondary depth').rating).toBe('weak');          // the rule is NOT changed: 0 of 2 open
  });
  test('no such schools: no row at all (a red "Weak" for "every good school is open" would be a false alarm)', () => {
    const open = [row('A Primary', 'primary', 8, 'strong'), row('A Secondary', 'secondary', 12, 'good')];
    expect(areaScorecard(assessArea(open)).map(x => x.dimension)).not.toContain('Schools with entry criteria');
  });
});

describe('entry-criteria schools: selective first, and a long list is cut', () => {
  const faith = (i) => row(`Faith School ${i}`, 'primary', 8 + i, 'strong', { admissions: 'Non-selective', gender: 'Mixed' });
  test('selective schools come first in restrictedAll, whatever the order of the table', () => {
    const rows = [row('Faith One', 'primary', 6, 'strong'), row('Tiffin', 'secondary', 13, 'strong', { admissions: 'Selective' })];
    rows[0].restrictions = ['faith'];
    const a = assessArea(rows);
    expect(a.restrictedAll.map(r => r.name)).toEqual(['Tiffin', 'Faith One']);
  });
  test('the scorecard note names three at most and counts the rest', () => {
    const rows = [1, 2, 3, 4, 5].map(i => { const r = faith(i); r.restrictions = ['faith']; return r; });
    const note = areaScorecard(assessArea(rows)).find(x => x.dimension === 'Schools with entry criteria').note;
    expect(note).toMatch(/^5 Strong or Good state schools .* have entry criteria \(Faith School 1: faith; Faith School 2: faith; Faith School 3: faith and 2 more\)/);
  });
});

