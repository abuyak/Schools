/**
 * Branch 1 (evaluate one school) — a sub-table with no data is MARKED, not silently dropped (same rule as the
 * Branch 2 comparison; see branch2-comparison.test.js). Part A's A3 is one section of bold-headed sub-tables, so a
 * missing one shows as its heading plus one italic line. The model's own data block must NOT carry the markers.
 * Uses the legacy 2026-10-09 captures (no network).
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { renderPartA, computeFlags, buildSlimBlock, INDEPENDENT_GCSE_READER_NOTE, PHASE_LABELS, PHASE_MARK } from '../../govuk.js';

const __dir = dirname(fileURLToPath(import.meta.url));
const fx = (urn) => JSON.parse(readFileSync(join(__dir, '..', 'fixtures', `${urn}.json`), 'utf8'));
const a3 = (school) => renderPartA(school, computeFlags(school)).find(s => /^A3\. Academic/.test(s.heading)).body;
const MARKER = /^_(No data available for this school|Not published for independent schools)\._$/;

/** [heading, marker line] pairs: every bold heading immediately followed by an italic marker. */
const markers = (body) => {
  const lines = body.split('\n');
  return lines.flatMap((l, i) => (/^\*\*[^*]+\*\*$/.test(l) && MARKER.test(lines[i + 1] ?? '') ? [[l.replace(/\*/g, ''), lines[i + 1]]] : []));
};

describe('independent secondary + sixth form (Caterham)', () => {
  const body = a3(fx('125427'));
  test('Progress 8 and post-16 destinations say they are not published for independents', () => {
    const m = Object.fromEntries(markers(body));
    expect(m['Progress 8']).toBe('_Not published for independent schools._');
    expect(m['Post-16 destinations']).toBe('_Not published for independent schools._');
  });
  test('sub-tables with simply no data say so', () => {
    const m = Object.fromEntries(markers(body));
    for (const h of ['Grade 5+ and 4+ English & Maths', 'A-level value-added — disadvantaged', 'Tech levels & T-levels', 'Applied general'])
      expect(m[h]).toBe('_No data available for this school._');
  });
  test('a sub-table that has data is a table, never a marker', () => {
    const marked = markers(body).map(([h]) => h);
    for (const h of ['Attainment 8', 'Cohort characteristics', 'A-level attainment']) {
      expect(body).toContain(`**${h}**\n|`);
      expect(marked).not.toContain(h);
    }
  });
});

describe('state secondary (Reigate): a state school is never told "independent"', () => {
  test('its missing Progress 8 says "no data", not "not published for independent schools"', () => {
    const body = a3(fx('145217'));
    expect(body).not.toContain('Not published for independent schools');
    expect(Object.fromEntries(markers(body))['Progress 8']).toBe('_No data available for this school._');
  });
});

describe('a school with full data (Redriff, legacy capture) has no markers at all', () => {
  test('nothing is invented', () => { expect(markers(a3(fx('137648')))).toEqual([]); });
});

describe('every marker is exactly two lines, after a bold heading, with no table', () => {
  test.each(['125427', '145217', '137648', '100065'])('%s', (urn) => {
    const lines = a3(fx(urn)).split('\n');
    lines.forEach((l, i) => {
      if (MARKER.test(l)) {
        expect(lines[i - 1]).toMatch(/^\*\*[^*]+\*\*$/);          // preceded by its heading
        expect((lines[i + 1] ?? '').startsWith('|')).toBe(false);  // and not followed by a table
      }
    });
  });
});

describe("the model's data block carries no markers (they are for the reader, not the prompt)", () => {
  test.each(['125427', '137648'])('%s', (urn) => {
    const block = buildSlimBlock(fx(urn));
    expect(block).not.toContain('No data available for this school');
    expect(block).not.toContain('Not published for independent schools');
  });
});

describe('independent schools: the IGCSE caveat sits above the GCSE tables, once', () => {
  test('Caterham (independent): the note is in A3, directly under the Key Stage 4 heading, exactly once', () => {
    const body = a3(fx('125427'));
    expect(body.split(INDEPENDENT_GCSE_READER_NOTE).length - 1).toBe(1);
    expect(body).toContain(`${PHASE_MARK} ${PHASE_LABELS.KS4}\n\n${INDEPENDENT_GCSE_READER_NOTE}`);
  });
  test('state schools (Reigate, Redriff) get no such note', () => {
    expect(a3(fx('145217'))).not.toContain('IGCSE');
    expect(a3(fx('137648'))).not.toContain('IGCSE');
  });
});

describe('Branch 1 A3 uses the same phase dividers as Branch 2', () => {
  test('Caterham (secondary + sixth form): a Secondary bar then a Sixth form bar, once each, and no bold "Key Stage" lines left', () => {
    const body = a3(fx('125427'));
    const marks = body.split('\n').filter(l => l.startsWith(PHASE_MARK));
    expect(marks).toEqual([`${PHASE_MARK} ${PHASE_LABELS.KS4}`, `${PHASE_MARK} ${PHASE_LABELS.KS5}`]);
    expect(body).not.toMatch(/^\*\*Key Stage/m);
  });
  test('the model block keeps its own plain headings (the bars are for the page only)', () => {
    expect(buildSlimBlock(fx('125427'))).toContain('**Key Stage 4 (2024/25)**');
    expect(buildSlimBlock(fx('125427'))).not.toContain(PHASE_MARK);
  });
});
