/**
 * C1 formatting (owner feedback 2026-12-06: "C1 section formatting looks broken"). The live answer for Micklefield School showed two things the
 * server can fix: the intro sentence runs straight onto the table, and the model bolds some dimension names and not others.
 */
import { readFileSync } from 'fs';
import { normaliseC1Table } from '../../index.js';

const live = JSON.parse(readFileSync(new URL('../fixtures/c1-live-micklefield.json', import.meta.url), 'utf8'));
const run = (body) => normaliseC1Table([{ heading: 'C1. School Character', body }])[0].body;

describe('normaliseC1Table on the live Micklefield answer', () => {
  const out = run(live.body);
  const lines = out.split('\n');
  test('the live input really had the faults', () => {
    expect(live.body).toMatch(/environment\.\n\| Dimension/);                 // no blank line before the table
    expect(live.body).toMatch(/\| \*\*Academic/);                            // a bolded dimension
    expect(live.body).toMatch(/\| Arts, music and creative \|/);             // and a plain one
  });
  test('the intro sentence and the table are separate paragraphs', () => {
    const i = lines.findIndex(l => l.startsWith('| Dimension'));
    expect(lines[i - 1]).toBe('');
    expect(lines[i - 2]).toMatch(/environment\.$/);
  });
  test('no dimension name carries markdown bold, so the page styles the column the same on every row', () => {
    const rows = lines.filter(l => l.startsWith('|') && !/^\|[-| :]+$/.test(l) && !l.startsWith('| Dimension'));
    expect(rows.length).toBeGreaterThanOrEqual(8);
    for (const r of rows) expect(r.split('|')[1]).not.toMatch(/\*\*/);
    expect(rows[0]).toMatch(/^\| Academic \/ high-attainment focus \| Strong \|/);
  });
  test('every table line is a complete row, and the closing paragraph follows after a blank line', () => {
    expect(lines.filter(l => l.startsWith('|')).every(l => l.trim().endsWith('|'))).toBe(true);
    expect(lines.at(-1)).toMatch(/^A child who thrives here/);
    expect(lines.at(-2)).toBe('');
  });
});
