/**
 * Branch 3 area table: what the reader sees (renderAreaSchools) and what the model is told (areaSchoolsModelBlock).
 */
import { renderAreaSchools, areaSchoolsModelBlock, CRITERIA_TEXT } from '../../area-schools.js';

const NAT = { KS2: { PTRWM_EXP: 62 }, KS4: { ATT8SCR: 46.1 } };
const row = (o) => ({ urn: '1', name: 'A School', group: 'primary', label: 'Primary', ages: '3–11', roll: 300, straightMi: 0.4, walk: { miles: 0.5, minutes: 11 }, detour: false,
  ofsted: { band: 'good', text: 'Good (March 2023)' }, ks2: { rwm: 70 }, ks4: null, bands: { inspection: 'good', ks2: 'good', results: 'good', overall: 'good', basis: 'both' }, ...o });
const sec = (n) => Array.from({ length: n }, (_, i) => row({ urn: `s${i}`, name: `Sec ${i}`, group: 'secondary', label: 'Secondary', ages: '11–16', ks2: null, ks4: { att8: 48 }, bands: { inspection: 'good', ks4: 'good', results: 'good', overall: 'good', basis: 'both' } }));
const render = (rows, o = {}) => renderAreaSchools(rows, { where: 'SE16 5LQ', walkingAvailable: true, ...o }).body;
const cells = (line) => line.split('|').slice(1, -1).map(c => c.trim());

describe('the table', () => {
  const rows = [
    row({ name: 'Near Primary' }),
    row({ urn: '2', name: 'Detour Primary', walk: { miles: 1.8, minutes: 40 }, straightMi: 0.8, detour: true }),
    ...sec(3),
    row({ urn: '9', name: 'Cavendish School', group: 'special', label: 'Special', ages: '11–16', ofsted: null, ks2: null, bands: {} }),
  ];
  const body = render(rows);
  const tableLines = body.split('\n').filter(l => l.startsWith('|'));

  test('a header, a separator and one row per school, in the order given', () => {
    expect(cells(tableLines[0])).toEqual(['School', 'Phase · ages', 'Walk', 'Inspection', 'Results', 'Overall']);
    expect(tableLines[1]).toMatch(/^\|---/);
    expect(tableLines).toHaveLength(2 + rows.length);
    expect(tableLines.slice(2).map(l => cells(l)[0].replace(/\*\*/g, '').replace(/ \(.*/, ''))).toEqual(['Near Primary', 'Detour Primary', 'Sec 0', 'Sec 1', 'Sec 2', 'Cavendish School']);
  });
  test('the walk is shown, with a ⚠ only on the detour, and the ⚠ is explained once', () => {
    const walks = Object.fromEntries(tableLines.slice(2).map(l => [cells(l)[0].replace(/\*\*/g, '').replace(/ \(.*/, ''), cells(l)[2]]));
    expect(walks['Near Primary']).toBe('0.5 mi · 11 min');
    expect(walks['Detour Primary']).toBe('1.8 mi · 40 min ⚠');
    expect(body.match(/⚠ The walk is at least 1\.5 times/g)).toHaveLength(1);
  });
  test('no ⚠ legend when nothing is a detour', () => {
    expect(render([row({})])).not.toContain('⚠');
  });
  test('inspection, results and overall start with the band word (the page turns it into a colour chip)', () => {
    const c = cells(tableLines[2]);
    expect(c[3]).toBe('Good (March 2023)');
    expect(c[4]).toBe('Good (reading, writing & maths 70%)');
    expect(c[5]).toBe('Good');
  });
  test('unscored schools say so and carry no bands', () => {
    expect(cells(tableLines[tableLines.length - 1]).slice(3)).toEqual(['—', '—', 'not scored']);
  });
  test('the criteria are printed under the table, the same every time', () => {
    for (const l of CRITERIA_TEXT) expect(body).toContain(l);
    expect(body).toMatch(/Strong = well above, Good = at or above, Mixed = a little below, Weak = well below/);
    expect(CRITERIA_TEXT.join('\n').length).toBeLessThan(1400);          // it was a wall of text: keep it short (the independent-schools note added about 450 characters)
    expect(body).toMatch(/Progress 8 is not published/);
  });
  test('the intro is honest about the crow-flies radius and what is scored', () => {
    expect(body).toMatch(/^6 schools within a mile of SE16 5LQ as the crow flies \(5 state schools banded/);
  });
});

describe('what is shown when data is missing', () => {
  test('an overall built on one measure says which', () => {
    const r = row({ bands: { inspection: null, ks2: 'strong', results: 'strong', overall: 'strong', basis: 'results only' }, ofsted: { band: null, text: 'Good (June 2013, out of date)' } });
    const c = cells(render([r]).split('\n').filter(l => l.startsWith('|'))[2]);
    expect(c[3]).toBe('Good (June 2013, out of date)');
    expect(c[5]).toBe('Strong (results only)');
  });
  test('an infant school has no KS2 results by design; a new school says "no results yet"', () => {
    const infant = row({ ages: '3–7', ks2: {}, bands: { inspection: 'good', overall: 'good', basis: 'inspection only' } });
    const newer = row({ urn: '3', ages: '3–11', ks2: {}, bands: {} });
    const lines = render([infant, newer]).split('\n').filter(l => l.startsWith('|'));
    expect(cells(lines[2])[4]).toBe('n/a (infant school)');
    expect(cells(lines[3])[4]).toBe('no results yet');
  });
  test('walking service down: straight-line distances, marked, with the reason', () => {
    const body = render([row({ walk: null })], { walkingAvailable: false });
    expect(body).toContain('0.4 mi*');
    expect(body).toMatch(/_\*Straight-line distances \(the walking-route service did not answer\)/);
    expect(render([row({ walk: null })], { walkingAvailable: false, walkingReason: 'HTTP 429' })).toMatch(/\(the walking-route service did not answer: HTTP 429\)/);
  });
  test('walking service up but no route for one school: say "straight line", not a made-up walk', () => {
    expect(render([row({ walk: null })])).toContain('0.4 mi (straight line)');
  });
  test('no schools → no section', () => { expect(renderAreaSchools([], { where: 'X', walkingAvailable: true })).toBeNull(); });
});

describe('secondary schools are scarce within a mile', () => {
  test.each([[0, /Only no secondary or all-through schools are within a mile/], [1, /Only 1 secondary or all-through school is within a mile/], [2, /Only 2 secondary or all-through schools are within a mile/]])(
    '%i → says so, and why it matters', (n, re) => { expect(render([row({}), ...sec(n)])).toMatch(re); });
  test('three or more → no note', () => { expect(render([row({}), ...sec(3)])).not.toContain('Only '); });
  test('an all-through school counts as a secondary option', () => {
    const at = (i) => row({ urn: `a${i}`, group: 'all-through', label: 'All-through', ages: '4–18' });
    expect(render([row({}), at(1), at(2), at(3)])).not.toContain('Only ');
  });
});

describe('what the model is told', () => {
  const rows = [row({ name: 'Near Primary' }), row({ urn: '2', name: 'Detour Primary', walk: { miles: 1.8, minutes: 40 }, straightMi: 0.8, detour: true }), row({ urn: '9', name: 'Cavendish School', group: 'special', label: 'Special', ages: '11–16', ofsted: null, ks2: null, bands: {} })];
  const block = areaSchoolsModelBlock(rows, 'SE16 5LQ', NAT);
  test('every school, with walking distance, Ofsted, results and the band, and the national figures it is compared with', () => {
    expect(block).toContain('Near Primary (URN 1) | Primary 3–11 | walk 0.5 mi/11 min | Ofsted: Good (March 2023) | KS2 RWM expected 70% (national 62%) | overall band: good');
    expect(block).toContain('Cavendish School (URN 9) | Special 11–16 | walk 0.5 mi/11 min | not scored');
  });
  test('a detour is spelled out so the model cannot call the school "close"', () => {
    expect(block).toMatch(/Detour Primary .*walk 1\.8 mi\/40 min \(LONG DETOUR vs straight line\)/);
  });
  test('it says the table is already shown, so the model does not repeat or re-derive it', () => {
    expect(block).toMatch(/already shown to the user as section A2; do NOT repeat or re-derive it/);
  });
});
