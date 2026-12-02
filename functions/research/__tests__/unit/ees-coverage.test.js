/**
 * The coverage ledger (docs/coverage/ees-ledger.json): every figure the DfE publishes for the current year is either shown, recorded as a
 * decision, or recorded as a known gap. Nothing is silently lost, and the list of known gaps only ever shrinks.
 *
 * Why: the map that connects the DfE's data to our page is a whitelist, and anything it did not carry vanished without a trace (found live on
 * Reigate Grammar School: A-level progress, grades and four years of points were published and shown as "no data"). See
 * scripts/build-coverage-ledger.mjs for the rules and how to update the ledger.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadEesMap, eesCoverage, getEesSchoolPerformance } from '../../ees-school.js';
import { gapsFromFixtures } from '../../scripts/build-coverage-ledger.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LEDGER = JSON.parse(fs.readFileSync(path.join(HERE, '..', '..', '..', '..', 'docs', 'coverage', 'ees-ledger.json'), 'utf8'));
const FIXTURES = path.join(HERE, '..', 'fixtures', 'ees');
const gaps = gapsFromFixtures();
const DATASETS = ['KS2', 'KS4', 'KS5'];

describe.each(DATASETS)('%s: the ledger matches what the DfE publishes and our map cannot reach', (key) => {
  const have = new Set(Object.keys(LEDGER[key].families));
  const now = new Set([...gaps[key].families.keys()]);

  test('NO NEW GAP: every published figure the map cannot reach is in the ledger (a new gap means new data, or a change to the map, that nobody has looked at)', () => {
    const fresh = [...now].filter(k => !have.has(k));
    expect({ dataset: key, newGaps: fresh, howToFix: fresh.length ? 'Show it (map it and render it), or run node scripts/build-coverage-ledger.mjs and give it a decision in docs/coverage/ees-ledger.json' : undefined }).toEqual({ dataset: key, newGaps: [], howToFix: undefined });
  });

  test('THE LEDGER ONLY SHRINKS: nothing in it is reachable any more (remove it by re-running node scripts/build-coverage-ledger.mjs)', () => {
    const stale = [...have].filter(k => !now.has(k));
    expect({ dataset: key, nowShown: stale }).toEqual({ dataset: key, nowShown: [] });
  });

  test('every decision has a reason, and every entry is either "excluded" or "undecided"', () => {
    for (const [k, f] of Object.entries(LEDGER[key].families)) {
      expect(['excluded', 'undecided']).toContain(f.status);
      if (f.status === 'excluded') expect({ k, reason: typeof f.reason === 'string' && f.reason.trim().length > 15 }).toEqual({ k, reason: true });
    }
  });

  test('the summary in the ledger is current (published and reachable counts, reference schools)', () => {
    expect(LEDGER[key].published).toBe(gaps[key].published);
    expect(LEDGER[key].reachable).toBe(gaps[key].reachable);
    expect(LEDGER[key].referenceSchools).toEqual(gaps[key].schools);
  });
});

describe('the headline gaps cannot hide as "undecided"', () => {
  // A column the page already shows (some mapped variable uses it), in the A level cohort the page is built around: a gap here is a bug
  // or a decision, never a backlog item. (This is the class of gap that hid A-level progress on Reigate Grammar School.)
  const spec = loadEesMap().KS5;
  const shownColumns = new Set(Object.values(spec.vars).map(v => v.c));
  test('KS5: A level and disadvantaged-A-level families in a column we show are never "undecided"', () => {
    const open = Object.entries(LEDGER.KS5.families)
      .filter(([k, f]) => f.status === 'undecided')
      .map(([k]) => k.split('|'))
      .filter(([col, combo]) => shownColumns.has(col) && (combo === 'Exam cohort=A level' || combo === 'Disadvantaged status=Disadvantaged&Exam cohort=A level'))
      .map(([col, combo]) => `${col} | ${combo}`);
    expect(open).toEqual([]);
  });
  test('the figures for A-level progress, both grades, best-3 points and retention are reachable (they were the Reigate Grammar gap)', () => {
    const cols = ['value_added', 'value_added_lower_ci', 'value_added_upper_ci', 'progress_banding', 'aps_per_entry', 'aps_per_entry_grade', 'best_three_alevels_aps', 'best_three_alevels_grade', 'retained_percent'];
    const cohort = Object.values(spec.vars).filter(v => JSON.stringify(v.f) === JSON.stringify({ 'Exam cohort': 'A level' }) && (v.p ?? 0) === 0).map(v => v.c);
    for (const c of cols) expect({ c, reachable: cohort.includes(c) }).toEqual({ c, reachable: true });
  });
});

describe('eesCoverage', () => {
  const spec = {
    period: '2024/2025', periods: ['2021/2022', '2022/2023', '2023/2024', '2024/2025'],
    indicatorIds: { value_added: 'A1', count: 'A2' },
    filterOptions: { f1: ['Exam cohort', 'A level'], f2: ['Exam cohort', 'Academic'], t: ['Disadvantaged status', 'Total'] },
    vars: { VA: { c: 'value_added', f: { 'Exam cohort': 'A level' } }, VA_24: { c: 'value_added', f: { 'Exam cohort': 'A level' }, p: -1 } },
  };
  const row = (period, filters, values) => ({ timePeriod: { period }, filters, values });
  test('a figure our map carries is reachable; one it does not is reported by column and filter', () => {
    const c = eesCoverage(spec, [row('2024/2025', { a: 't', b: 'f1' }, { A1: '0.04', A2: '138' }), row('2024/2025', { a: 't', b: 'f2' }, { A1: '0.03' })]);
    expect(c).toMatchObject({ published: 3, reachable: 1 });
    expect([...c.unreached.keys()].sort()).toEqual(['count|Exam cohort=A level', 'value_added|Exam cohort=Academic']);
    expect(c.unreached.get('count|Exam cohort=A level')).toEqual({ count: 1, example: '138' });
  });
  test('"Total" is not a filter; suppressed figures and older years do not count', () => {
    const c = eesCoverage(spec, [row('2024/2025', { a: 't', b: 'f1' }, { A1: 'z', A2: 'c' }), row('2023/2024', { a: 't', b: 'f1' }, { A2: '140' })]);
    expect(c).toMatchObject({ published: 0, reachable: 0 });
    expect(c.unreached.size).toBe(0);
  });
  test('a previous-year mapping (p: -1) does not make the CURRENT year reachable', () => {
    const only24 = { ...spec, vars: { VA_24: spec.vars.VA_24 } };
    expect(eesCoverage(only24, [row('2024/2025', { a: 't', b: 'f1' }, { A1: '0.04' })]).reachable).toBe(0);
  });
});

describe('production log: ees_unshown', () => {
  test('getEesSchoolPerformance logs, per data set, how many published figures it cannot reach (a count and the top families, never the values)', async () => {
    const lines = [];
    const rec = (k, u) => { try { return JSON.parse(fs.readFileSync(path.join(FIXTURES, `${k}-${u}.json`), 'utf8')); } catch { return null; } };      // no recording for a data set = that request failed
    const fetchJson = async (url) => {
      const spec = Object.values(loadEesMap()).find(s => url.includes(s.dataSetId));
      return spec ? rec(spec.namespace.split('_')[0], '125427') : null;
    };
    await getEesSchoolPerformance('125427', { fetchJson, log: (event, props) => lines.push({ event, ...props }) });
    const ev = lines.filter(l => l.event === 'ees_unshown');
    expect(ev.map(e => e.dataset).sort()).toEqual(['KS4', 'KS5']);
    for (const e of ev) {
      expect(e.published).toBeGreaterThan(0);
      expect(e.unreached).toBe(e.published - e.reachable);
      expect(e.top.length).toBeLessThanOrEqual(5);
      expect(JSON.stringify(e)).not.toMatch(/\d\.\d+/);        // no data values in the log line
    }
  });
});
