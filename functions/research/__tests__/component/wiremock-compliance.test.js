/**
 * Wiremock compliance — seam 4 in docs/architecture.html.
 *
 * The specs in docs/mocks/ are the contract for what each branch renders. These tests parse the spec's
 * "Section order" block and check the REAL server renderers against it: every heading is a known section,
 * in spec order, and only sections the spec says the server renders are produced by the server.
 * Sections may be absent (they are conditional on phase and data); they may not be unknown or out of order.
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { renderPartA, computeFlags, renderPartAComparison, renderPartBArea } from '../../govuk.js';
import { loadSectionOrder, checkAgainstSpec } from '../support/wiremock-spec.js';
import { renderAreaSchools } from '../../area-schools.js';

const __dir = dirname(fileURLToPath(import.meta.url));
const fx = (urn) => JSON.parse(readFileSync(join(__dir, '..', 'fixtures', `${urn}.json`), 'utf8'));
const ALL = ['124987', '125068', '125357', '125427', '137648', '145005', '145217', '102055', '100065'];
const clean = (r) => ({ unknown: [], wrongOwner: [], outOfOrder: [], ...r });

const spec2 = loadSectionOrder('output-wiremock-branch-2-v2.md');
const spec3 = loadSectionOrder('output-wiremock-branch-3-v1.md');

describe('the specs themselves parse', () => {
  test('Branch 2 v2: A1 … C5, unique ids, owners as documented', () => {
    const ids = spec2.map(s => s.id);
    expect(ids[0]).toBe('A1');
    expect(ids.at(-1)).toBe('C5');
    expect(new Set(ids).size).toBe(ids.length);
    const owner = Object.fromEntries(spec2.map(s => [s.id, s.owner]));
    expect(owner).toMatchObject({ A1: 'server', 'A2.obs': 'ai', 'A3.17': 'server', 'A3.obs': 'ai', A8: 'server', B1: 'ai', C1: 'ai', C5: 'ai' });
    expect(spec2.filter(s => /^A3\.\d+$/.test(s.id)).length).toBe(17);
  });

  test('Branch 3 v1: the school table A2 and the area tables B1–B4 are server-rendered; the rest of A and C are AI', () => {
    const owner = Object.fromEntries(spec3.map(s => [s.id, s.owner]));
    expect(owner).toMatchObject({ A1: 'ai', A2: 'server', A3: 'ai', B1: 'server', B2: 'server', B3: 'server', B4: 'server', C1: 'ai' });
  });
});

describe('Branch 1: renderPartA follows the shared Part A order', () => {
  // The single-school page uses one "A3. Academic Performance" section where the comparison has A3.1–A3.17.
  const alias = { A3: 'A3.1' };
  test.each(ALL)('school %s', (urn) => {
    const s = fx(urn);
    const r = checkAgainstSpec(renderPartA(s, computeFlags(s)), spec2, { alias, expectOwner: 'server' });
    expect(clean(r)).toEqual({ unknown: [], wrongOwner: [], outOfOrder: [] });
  });
});

describe('Branch 2: renderPartAComparison follows the spec', () => {
  /**
   * The spec numbers the phase subsections separately: Primary (KS2) A3.1–A3.10, Secondary (KS4) A3.1–A3.10,
   * Sixth form (KS5) A3.11–A3.17. So a mixed comparison legitimately repeats "A3.1". "In order" therefore means:
   *   1. the macro order holds (identity, inspection, ALL of A3, then A4 onwards), and
   *   2. inside each phase block (opened by a section carrying _phaseLabel) the A3 numbering ascends, and
   *   3. the phase blocks themselves come Primary → Secondary → Sixth form.
   */
  const PHASE_ORDER = ['Primary', 'Secondary', 'Sixth form'];
  const a3 = (secs) => secs.filter(s => /^A3\.\d+\./.test(s.heading));

  function phaseBlocks(secs) {
    const blocks = [];
    for (const s of a3(secs)) {
      if (s._phaseLabel || !blocks.length) blocks.push({ label: s._phaseLabel ?? '(none)', secs: [] });
      blocks.at(-1).secs.push(s);
    }
    return blocks;
  }

  test.each([
    ['independent secondary vs independent all-through', ['125427', '100065']],
    ['state primary vs state secondary (KS2 + KS4)', ['137648', '145217']],
    ['two state secondaries with sixth forms (KS4 + KS5)', ['145217', '102055']],
    ['infant vs junior (KS2 only)', ['124987', '125068']],
    ['state sixth form vs independent', ['145005', '125427']],
  ])('%s', (_label, urns) => {
    const secs = renderPartAComparison(urns.map(fx));

    // 1. macro order, with every A3.n collapsed to one position
    const macro = checkAgainstSpec(secs, spec2, { expectOwner: 'server', alias: (id) => (/^A3\.\d+$/.test(id) ? 'A3.1' : undefined) });
    expect(clean(macro)).toEqual({ unknown: [], wrongOwner: [], outOfOrder: [] });

    // 2. numbering ascends inside each phase block
    const blocks = phaseBlocks(secs);
    for (const b of blocks) expect({ block: b.label, ...clean(checkAgainstSpec(b.secs, spec2)) }).toEqual({ block: b.label, unknown: [], wrongOwner: [], outOfOrder: [] });

    // 3. every block is labelled, and the labels come in phase order
    expect(blocks.every(b => b.label !== '(none)')).toBe(true);
    const ranks = blocks.map(b => PHASE_ORDER.findIndex(p => b.label.startsWith(p)));
    expect(ranks.every(r => r >= 0)).toBe(true);
    expect(ranks).toEqual([...ranks].sort((x, y) => x - y));
  });

  test('never emits a section the spec assigns to the AI', () => {
    const aiIds = new Set(spec2.filter(s => s.owner === 'ai').map(s => s.id));
    const secs = renderPartAComparison(['125427', '100065'].map(fx));
    expect(checkAgainstSpec(secs, spec2).unknown).toEqual([]);
    for (const s of secs) expect(aiIds.has((s.heading.match(/^([ABC]\d+(?:\.\d+)?)/) ?? [])[1])).toBe(false);
  });
});

describe('Branch 3: area sections', () => {
  const area = fx('137648').area;

  test('renderPartBArea produces B1–B4 in spec order, all server-owned', () => {
    const r = checkAgainstSpec(renderPartBArea(area), spec3, { expectOwner: 'server' });
    expect(clean(r)).toEqual({ unknown: [], wrongOwner: [], outOfOrder: [] });
  });

  /**
   * RESOLVED (2026-12-01; was TD-026): the spec's A2 is now the server-rendered "Nearby Schools" table (area-schools.js),
   * matching the code. The model's own shortlist is A3, drawn from that table.
   */
  test('A2 is the server-rendered "Nearby Schools" table in the spec and in the code', () => {
    expect(spec3.find(s => s.id === 'A2')).toMatchObject({ title: 'Nearby Schools', owner: 'server' });
    const a2 = renderAreaSchools([{ urn: '1', name: 'A School', group: 'primary', label: 'Primary', ages: '3–11', straightMi: 0.4, walk: null, bands: {}, ofsted: null }], { where: 'SE16 5LQ', walkingAvailable: false });
    expect(a2.heading).toBe('A2. Nearby Schools');
  });
});

describe('the checker itself catches real problems', () => {
  const H = (...hs) => hs.map(heading => ({ heading }));
  test('an unknown section', () => {
    expect(checkAgainstSpec(H('A1. School Identity', 'A9. Something New'), spec2).unknown).toEqual(['A9. Something New']);
  });
  test('sections out of order', () => {
    expect(checkAgainstSpec(H('A4. Intake & Cohort', 'A1. School Identity'), spec2).outOfOrder).toHaveLength(1);
  });
  test('a server renderer producing an AI-owned section', () => {
    expect(checkAgainstSpec(H('A2. Observations'), spec2, { expectOwner: 'server' }).wrongOwner).toHaveLength(1);
  });
});
