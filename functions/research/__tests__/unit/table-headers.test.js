/**
 * Academic performance table headers (owner, 2026-12-07, feedback ticket cKJMp9hu): the school's own columns say "School - ..."
 * and the local authority column is always "Loc. Authority", never "Local Authority" or "LA".
 * Read from the saved reference-school snapshots (every key stage, state and independent), which the govuk-fixtures test keeps in step with the code.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../snapshots');
const files = fs.readdirSync(DIR).filter(f => f.endsWith('.slim.md'));
const headerCells = (text) => text.split('\n').filter(l => l.startsWith('| Category |')).flatMap(l => l.split('|').map(c => c.trim()).filter(Boolean));

describe('table headers in the reference answers', () => {
  test('there are reference snapshots to check', () => { expect(files.length).toBeGreaterThanOrEqual(7); });

  test.each(files)('%s: pupil columns are prefixed "School - ", and the local authority column says "Loc. Authority"', (f) => {
    const text = fs.readFileSync(path.join(DIR, f), 'utf8');
    const cells = headerCells(text);
    for (const bare of ['All pupils', 'All Pupils', 'Girls', 'Boys', 'Local Authority', 'LA']) expect(cells).not.toContain(bare);
    for (const c of cells) {
      if (/^school - /i.test(c)) expect(c).toMatch(/^School - (All Pupils|Girls|Boys)$/);
    }
    // no table row is labelled "Local Authority" any more either
    expect(text).not.toMatch(/^\| Local Authority \|/m);
  });

  test('somewhere in the references the new headers really appear (the check above is not vacuous)', () => {
    const all = files.map(f => headerCells(fs.readFileSync(path.join(DIR, f), 'utf8'))).flat();
    expect(all).toContain('School - All Pupils');
    expect(all).toContain('School - Girls');
    expect(all).toContain('Loc. Authority');
  });
});
