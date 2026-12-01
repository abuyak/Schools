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
import { renderPartAComparison, COMPARISON_A3_HEADINGS, INDEPENDENT_GCSE_READER_NOTE } from '../../govuk.js';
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
    const order = a3(secs).map(s => s.heading.match(/^A3\.(\d+)/)[1]).map(Number);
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

describe('a sub-section with no data is MARKED, not dropped — the A3 numbering never has a hole', () => {
  const ids = (secs) => a3(secs).map(s => s.heading);

  test('Caterham vs UCS (KS4 + KS5): every spec sub-section is present once, in spec order', () => {
    const secs = renderPartAComparison([fx('125427'), fx('100065')]);
    expect(ids(secs)).toEqual([...COMPARISON_A3_HEADINGS.KS4, ...COMPARISON_A3_HEADINGS.KS5]);
  });

  test('Redriff vs Reigate (KS2 + KS4, no sixth form): KS2 then KS4, and no KS5 markers', () => {
    const secs = renderPartAComparison([fx('137648'), fx('145217')]);
    expect(ids(secs)).toEqual([...COMPARISON_A3_HEADINGS.KS2, ...COMPARISON_A3_HEADINGS.KS4]);
  });

  test('a marker is one italic line, flagged _empty, with no table; a real section is never flagged', () => {
    const secs = a3(renderPartAComparison([fx('125427'), fx('100065')]));
    const markers = secs.filter(s => s._empty);
    expect(markers.length).toBeGreaterThan(0);
    for (const m of markers) expect(m.body).toMatch(/^_[^|\n]+\._$/);
    for (const r of secs.filter(s => !s._empty)) expect(r.body).toContain('|');
  });

  test('why it is missing is stated: independents have no Progress 8; the spec sections with no source say "no data"', () => {
    const secs = a3(renderPartAComparison([fx('125427'), fx('100065')]));
    const by = (h) => secs.find(s => s.heading === h);
    expect(by('A3.2. Progress 8').body).toBe('_Not published for independent schools._');
    expect(by('A3.13. A-level Value-Added — Disadvantaged')).toMatchObject({ _empty: true, body: '_No data available for these schools._' });
    expect(by('A3.15. Tech Levels & Applied General')._empty).toBe(true);
  });

  test('nothing the builder emits is lost: every A3 heading rendered for these pairs is in the spec list', () => {
    const known = new Set(Object.values(COMPARISON_A3_HEADINGS).flat());
    for (const pair of [['125427', '100065'], ['137648', '145217'], ['125068', '137648'], ['145217', '102055']]) {
      for (const h of ids(renderPartAComparison(pair.map(fx)))) expect(known.has(h)).toBe(true);
    }
  });

  test('a phase divider still sits on the first section of each phase, even when that one is a marker', () => {
    const l = labelled(renderPartAComparison([fx('125427'), fx('100065')]));
    expect(l.map(s => s.heading)).toEqual(['A3.1. Attainment 8', 'A3.11. A-level Attainment']);
  });

  test('the deterministic A3 analysis is attached to a real table, never to a marker', () => {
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
