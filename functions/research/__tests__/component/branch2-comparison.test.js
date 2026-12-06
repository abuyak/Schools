/**
 * Branch 2 (compare) — rendering contract for the server-rendered A3 tables.
 *
 * Covers what the wiremock (docs/mocks/output-wiremock-branch-2-v2.md) asks for and what was wrong in
 * production on 2026-11-30:
 *   - clear dividers between Primary (KS2) / Secondary (KS4) / Sixth form (KS5)
 *   - KS5 "Results Over Time" (A3.16) and "Subjects Entered" (A3.17) are rendered
 *   - a MISSING figure is "—", never "0.0" / "0.0%"  (root cause: Number(null) === 0)
 *   - rows/sections with no data for any school are hidden
 * Uses the legacy 2026-10-09 captures, so it needs no network.
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { renderPartAComparison, buildComparisonBlock, COMPARISON_A3_HEADINGS, INDEPENDENT_GCSE_READER_NOTE, A3_MISSING_HEADING } from '../../govuk.js';
import { normaliseComparisonTable, tagPartLabels } from '../../index.js';

const __dir = dirname(fileURLToPath(import.meta.url));
const fx = (urn) => JSON.parse(readFileSync(join(__dir, '..', 'fixtures', `${urn}.json`), 'utf8'));
const a3 = (sections) => sections.filter(s => /^A3\./.test(s.heading));
const labelled = (sections) => a3(sections).filter(s => s._phaseLabel);

describe('phase dividers inside A3', () => {
  test('secondary + sixth form: one divider each, on the first section of the phase', () => {
    const secs = renderPartAComparison([fx('125427'), fx('100065')]);   // Caterham vs UCS (independents, 11–18/19)
    const l = labelled(secs);
    expect(l.map(s => s._phaseLabel)).toEqual(['Secondary — Key Stage 4 (GCSE)', 'Sixth form — Key Stage 5 (A-level)']);
    expect(l.map(s => s.heading)).toEqual(['A3.1. Attainment 8', 'A3.11. A-level Attainment']);
    // the KS4 divider comes before every KS4 section and the KS5 divider before every KS5 section
    const order = a3(secs).map(s => s.heading);
    expect(order.indexOf('A3.1. Attainment 8')).toBeLessThan(order.indexOf('A3.11. A-level Attainment'));
  });

  test('primary school gets the Primary (KS2) divider', () => {
    const secs = renderPartAComparison([fx('125068'), fx('137648')]);   // junior vs primary
    expect(labelled(secs).map(s => s._phaseLabel)).toEqual(['Primary — Key Stage 2']);
    expect(labelled(secs)[0].heading).toBe('A3.1. Cohort');
  });

  test('primary vs secondary shows both KS2 and KS4 dividers', () => {
    const secs = renderPartAComparison([fx('137648'), fx('145217')]);
    expect(labelled(secs).map(s => s._phaseLabel)).toEqual(['Primary — Key Stage 2', 'Secondary — Key Stage 4 (GCSE)']);
  });

  test('labels survive the handler pipeline (normaliseComparisonTable → tagPartLabels)', () => {
    const secs = renderPartAComparison([fx('125427'), fx('100065')]);
    const out = tagPartLabels(normaliseComparisonTable(secs, ['Caterham School', 'University College School']));
    expect(labelled(out).length).toBe(2);
  });

  test('frontend renders the label and styles it (guards against accidental removal)', () => {
    const app = readFileSync(join(__dir, '..', '..', '..', '..', 'web', 'app.js'), 'utf8');
    const css = readFileSync(join(__dir, '..', '..', '..', '..', 'web', 'styles.css'), 'utf8');
    expect(app).toContain('_phaseLabel');
    expect(app).toContain('phase-divider');
    expect(css).toContain('.phase-divider');
  });
});

describe('KS5 sections required by the wiremock', () => {
  const secs = renderPartAComparison([fx('125427'), fx('100065')]);
  const body = (re) => secs.find(s => re.test(s.heading))?.body ?? '';

  test('A3.16 Results Over Time — KS5 is rendered with the years that have data', () => {
    const b = body(/^A3\.16\./);
    expect(b).toContain('Average points (2025)');
    expect(b).toContain('Average points (2024)');
  });

  test('A3.17 Subjects Entered — KS5 lists subjects for both schools', () => {
    const b = body(/^A3\.17\./);
    expect(b).toContain('Mathematics');
    expect(b).toMatch(/\d+ entries \(\d+% A–B\)/);
  });

  test('KS5 sections come in spec order', () => {
    const order = a3(secs).filter(s => /^A3\.\d+\./.test(s.heading)).map(s => s.heading.match(/^A3\.(\d+)/)[1]).map(Number);
    const ks5 = order.filter(n => n >= 11);
    expect(ks5).toEqual([...ks5].sort((a, b) => a - b));
  });
});

describe('missing data is shown as "—", never as zero', () => {
  // A school with an empty performance namespace (e.g. data source down) must not render 0.0 / 0.0%.
  const empty = (urn) => ({ ...fx(urn), performance: { L: fx(urn).performance.L, KS4_25: [] } });

  test('no "0.0" or "0.0%" cell appears when every figure is missing', () => {
    const secs = renderPartAComparison([empty('125427'), empty('100065')]);
    const text = a3(secs).map(s => s.body).join('\n');
    expect(text).not.toMatch(/\|\s*0\.0%?\s*\|/);
  });

  test('DfE zero markers on the real captures are shown as "—" (disadvantaged / EAL / SEN rows)', () => {
    const secs = renderPartAComparison([fx('125427'), fx('100065')]);
    const text = a3(secs).map(s => s.body).join('\n');
    expect(text).not.toMatch(/% disadvantaged \| 0\.0%/);
    expect(text).not.toMatch(/\| English element \| 0\.0 /);
  });

  test('rows with no data for any school are dropped and empty sections removed', () => {
    const secs = renderPartAComparison([empty('125427'), empty('100065')]);
    expect(a3(secs).filter(s => !String(s.body).trim())).toEqual([]);   // no empty A3 sections
  });
});

describe('sub-sections with no data are NAMED in one line, not drawn as empty entries', () => {
  const ids = (secs) => a3(secs).map(s => s.heading);
  const real = (secs) => ids(secs).filter(h => h !== A3_MISSING_HEADING);
  const marker = (secs) => secs.find(s => s.heading === A3_MISSING_HEADING);

  test('Caterham vs UCS (KS4 + KS5): the real tables are in spec order, and EVERY other spec table is named in the one line (nothing vanishes)', () => {
    const secs = renderPartAComparison([fx('125427'), fx('100065')]);
    const spec = [...COMPARISON_A3_HEADINGS.KS4, ...COMPARISON_A3_HEADINGS.KS5];
    const shown = real(secs);
    expect(shown).toEqual(spec.filter(h => shown.includes(h)));                          // spec order
    const named = marker(secs).body;
    for (const h of spec.filter(x => !shown.includes(x))) expect(named).toContain(h.replace(/^(A3\.\d+)\.\s*/, '$1 '));
    expect(shown.length + spec.filter(x => !shown.includes(x)).length).toBe(spec.length);
  });

  test('Redriff vs Reigate (KS2 + KS4, no sixth form): KS2 then KS4, and KS5 is not mentioned at all', () => {
    const secs = renderPartAComparison([fx('137648'), fx('145217')]);
    const shown = real(secs);
    const spec = [...COMPARISON_A3_HEADINGS.KS2, ...COMPARISON_A3_HEADINGS.KS4];
    expect(shown).toEqual(spec.filter(h => shown.includes(h)));
    expect(marker(secs)?.body ?? '').not.toMatch(/A3\.1[1-7]/);
  });

  test('the single line is one italic line, flagged _empty, with no table, placed after the last real A3 table; real sections are never flagged', () => {
    const secs = renderPartAComparison([fx('125427'), fx('100065')]);
    const markers = secs.filter(s => s._empty);
    expect(markers).toHaveLength(1);
    expect(markers[0].body).toMatch(/^_[^|\n]+\._$/);
    const all = a3(secs).map(s => s.heading); expect(all.at(-1)).toBe(A3_MISSING_HEADING);
    for (const r of a3(secs).filter(s => !s._empty)) expect(r.body).toContain('|');
  });

  test('why it is missing is stated: independents have no Progress 8 or post-16 destinations; the others say "no figures"', () => {
    const body = marker(renderPartAComparison([fx('125427'), fx('100065')])).body;
    expect(body).toMatch(/^_No figures for these schools in: /);
    expect(body).toContain('A3.2 Progress 8'); expect(body).toContain('A3.13 A-level Value-Added — Disadvantaged'); expect(body).toContain('A3.15 Tech Levels & Applied General');
    expect(body).toMatch(/Progress 8 and post-16 destinations are not published for independent schools\.\_$/);
  });

  test('a state/independent mix does NOT claim "not published for independent schools" (Progress 8 exists for the state school)', () => {
    const secs = renderPartAComparison([fx('145217'), fx('125427')]);
    expect(marker(secs)?.body ?? '').not.toMatch(/not published for independent schools/);
  });

  test('nothing the builder emits is lost: every real A3 heading for these pairs is in the spec list', () => {
    const known = new Set(Object.values(COMPARISON_A3_HEADINGS).flat());
    for (const pair of [['125427', '100065'], ['137648', '145217'], ['125068', '137648'], ['145217', '102055']]) {
      for (const h of real(renderPartAComparison(pair.map(fx)))) expect(known.has(h)).toBe(true);
    }
  });

  test('a phase divider still sits on the first section of each phase, even when that one is a marker', () => {
    const l = labelled(renderPartAComparison([fx('125427'), fx('100065')]));
    expect(l.map(s => s.heading)).toEqual(['A3.1. Attainment 8', 'A3.11. A-level Attainment']);
  });

  test('the deterministic A3 analysis is attached to a real table, never to the one-line marker', () => {
    const secs = a3(renderPartAComparison([fx('125427'), fx('100065')]));
    for (const m of secs.filter(s => s._empty)) expect(m.body.split('\n')).toHaveLength(1);
  });
});

describe('a school that could not be resolved never looks like a school with no data', () => {
  const unresolved = { input: 'University College School', identity: null, ofsted: null, performance: null, financial: null };
  const secs = renderPartAComparison([fx('125427'), unresolved]);
  const a1 = secs.find(s => /^A1\./.test(s.heading)).body;

  test('A1 says, in words, that it could not be matched (and names the school)', () => {
    expect(a1).toContain('_University College School could not be matched to a school in the government register (GIAS)');
  });
  test('a resolved pair gets no such note', () => {
    const ok = renderPartAComparison([fx('125427'), fx('100065')]).find(s => /^A1\./.test(s.heading)).body;
    expect(ok).not.toContain('could not be matched');
  });
  test('no table cell is blank or the text "undefined" (A1 phase cell, A7 IMD decile)', () => {
    for (const sec of secs) {
      expect(sec.body).not.toMatch(/undefined/);
      for (const row of sec.body.split('\n').filter(l => l.startsWith('|') && !/^\|[\s|:-]+\|$/.test(l)))
        expect(row.split('|').slice(1, -1).slice(1).some(c => c.trim() === '')).toBe(false);   // (the header's top-left cell is legitimately empty)
    }
  });
});

describe('independent schools in a comparison: the IGCSE caveat leads the GCSE tables', () => {
  test('two independents: the note is the first line of A3.1, once in the whole report', () => {
    const secs = renderPartAComparison([fx('125427'), fx('100065')]);
    expect(secs.find(s => s.heading === 'A3.1. Attainment 8').body.startsWith(INDEPENDENT_GCSE_READER_NOTE + '\n\n|')).toBe(true);
    expect(secs.filter(s => s.body.includes(INDEPENDENT_GCSE_READER_NOTE))).toHaveLength(1);
  });
  test('independent vs state: still shown (the comparison is the risky one)', () => {
    const secs = renderPartAComparison([fx('125427'), fx('145217')]);
    expect(secs.find(s => s.heading === 'A3.1. Attainment 8').body).toContain(INDEPENDENT_GCSE_READER_NOTE);
  });
  test('two state schools: no note', () => {
    expect(renderPartAComparison([fx('145217'), fx('102055')]).some(s => s.body.includes('IGCSE'))).toBe(false);
  });
});


describe('A4 free-school-meals row: only where it means something (it said "(indep — near 0%)", which nothing supports)', () => {
  const a4 = (urns) => renderPartAComparison(urns.map(fx)).find(s => /^A4\./.test(s.heading));
  test('two independent schools: no FSM row at all, and nothing claims a figure; the pupils-on-roll row keeps the table', () => {
    const b = a4(['125427', '100065']).body;
    expect(b).not.toMatch(/FSM|near 0%|indep/i);        // no row, and no generated sentence either (it used to say "FSM rates are equal (0.0%)")
    expect(b).toMatch(/\| Pupils on roll \|/);
  });
  test('a state school and an independent one: the state figure, and "n/a (independent)" for the other (never an invented number)', () => {
    const row = a4(['145217', '125427']).body.split('\n').find(l => l.startsWith('| FSM eligible %'));
    expect(row).toBeDefined();
    expect(row).toContain('n/a (independent)');
    expect(row).toMatch(/\| \d+(\.\d+)?% \|/);
    expect(row).not.toMatch(/near 0%/);
  });
  test('two state schools: both figures', () => {
    const row = a4(['137648', '145217']).body.split('\n').find(l => l.startsWith('| FSM eligible %'));
    expect(row).not.toContain('n/a');
  });
});

describe('A3.14: the national column', () => {
  test('advanced maths shows the England figure (it read a key that does not exist), as in Branch 1', () => {
    const b = renderPartAComparison(['125427', '100065'].map(fx)).find(s => /^A3\.14\./.test(s.heading)).body;
    expect(b).toMatch(/% achieving advanced maths \|[^\n]*\| 30% \|/);
  });
  test('the figures the DfE does not publish nationally stay "—" (no invented England number for AAB, higher education or sustained destinations)', () => {
    const b = renderPartAComparison(['125427', '100065'].map(fx)).find(s => /^A3\.14\./.test(s.heading)).body;
    const row = b.split('\n').find(l => l.startsWith('| % AAB in ≥2 facilitating subjects'));
    expect(row.trim().endsWith('| — |')).toBe(true);
  });
});

describe('A2: an ungraded latest inspection says what the school was last judged (visitor feedback, Reigate School vs Highgate Wood)', () => {
  const a2 = (secs) => secs.find(s => /^A2\./.test(s.heading)).body;
  const ungraded = (urn, lastGraded) => { const f = structuredClone(fx(urn)); f.ofsted = { ...f.ofsted, overall: 'Ungraded inspection', date: '27 January 2026', lastGraded }; return f; };
  const graded = { overall: 'Good', date: '14 June 2019', reportUrl: 'https://files.ofsted.gov.uk/v1/file/111' };

  test('a "Last graded inspection" row gives the earlier grade, date and report for the ungraded school and a dash for the graded one', () => {
    const body = a2(renderPartAComparison([fx('145217'), ungraded('137648', graded)]));
    expect(body).toContain('| Overall grade | Good | Ungraded inspection |');
    expect(body).toContain('| Last graded inspection | — | Good (14 June 2019) · [report](https://files.ofsted.gov.uk/v1/file/111) |');
  });
  test('no earlier graded report could be read: it says "none found" rather than leaving the reader with nothing', () => {
    expect(a2(renderPartAComparison([fx('145217'), ungraded('137648', null)]))).toContain('| Last graded inspection | — | none found |');
  });
  test('both latest inspections graded: no extra row', () => {
    expect(a2(renderPartAComparison([fx('145217'), fx('137648')]))).not.toContain('Last graded inspection');
  });
  test('the model is given the same fact (so it does not write "no comparable grade yet")', () => {
    const block = buildComparisonBlock([fx('145217'), ungraded('137648', graded)]);
    expect(block).toMatch(/Last graded inspection \(use this when the latest is ungraded\)[^\n]*Good \(14 June 2019\)/);
    expect(buildComparisonBlock([fx('145217'), fx('137648')])).not.toContain('Last graded inspection');
  });
});
