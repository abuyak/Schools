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
import { renderPartAComparison } from '../../govuk.js';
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
