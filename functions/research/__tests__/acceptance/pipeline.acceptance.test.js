/**
 * ACCEPTANCE — a whole request, end to end, per branch and school type (seams 1 → 8 in docs/architecture.html).
 *
 *   handler → govuk.js (real code, recorded government HTTP) → scripted model → response pipeline → JSON
 *
 * What this proves: the wiring and the page structure — the right sources were called, the right data reached the
 * tables, the two model calls happened in the right order, and the merged page follows the wiremock spec.
 * What it does NOT prove: the quality of any model-written text (that is the on-demand eval).
 *
 * Cassettes: __tests__/fixtures/http/. Re-record with `npm run record-cassettes` and review the diff.
 * HM Land Registry is stubbed as 403 (it rejects non-UK IPs), so property prices are not covered here.
 */
import { runScenario } from '../support/run-scenario.js';
import { SCENARIOS } from '../support/scenarios.js';
import { loadSectionOrder, checkAgainstSpec, headingId } from '../support/wiremock-spec.js';
import { imdPlain } from '../../govuk.js';

const spec2 = loadSectionOrder('output-wiremock-branch-2-v2.md');
const spec3 = loadSectionOrder('output-wiremock-branch-3-v1.md');
const UNNUMBERED = new Set(['Official Sources', 'Primary Sources', 'Secondary Sources']);   // the sources sections carry no A/B/C number

// A scenario parses ~2 MB of recorded pages and a PDF, so it takes a few seconds. Run each at most once per file,
// and never overlap two (they swap the global fetch).
const SLOW = 120_000;
const memo = new Map();
const run = (name) => { if (!memo.has(name)) memo.set(name, runScenario(name)); return memo.get(name); };

const clean = (r) => ({ unknown: [], wrongOwner: [], outOfOrder: [], ...r });
const get = (body, re) => (body.sections ?? []).find(s => re.test(s.heading));

/** What each recorded scenario must produce. Flags come from the real `govuk_manifest` log line. */
const MATRIX = [
  { name: 'b1-redriff-primary', spec: spec2, alias: { A3: 'A3.1' }, calls: ['call1', 'call2'],
    manifest: [{ identity: true, ofsted: true, parentView: true, performance: true, financial: true, area: true }],
    a1: [/Redriff Primary/, /137648/, /ages 3–11/], a3Has: ['Key Stage 2'], a3Not: ['Key Stage 4', 'Key Stage 5'] },
  { name: 'b1-reigate-secondary', spec: spec2, alias: { A3: 'A3.1' }, calls: ['call1', 'call2'],
    manifest: [{ identity: true, ofsted: true, parentView: true, performance: true, financial: true, area: true }],
    a1: [/Reigate School/, /145217/, /ages 11–16/], a3Has: ['Key Stage 4', 'Attainment 8'], a3Not: ['Key Stage 2'] },
  { name: 'b1-caterham-independent', spec: spec2, alias: { A3: 'A3.1' }, calls: ['call1', 'call2'],
    manifest: [{ identity: true, ofsted: true, parentView: false, performance: true, financial: false, area: true }],
    a1: [/Caterham School/, /125427/, /ages 10–19/, /Selective/, /Christian/], a3Has: ['Key Stage 4'], a3Not: ['Key Stage 2'] },
  { name: 'b2-caterham-vs-ucs', spec: spec2, alias: {}, calls: ['call1', 'call2'],
    manifest: [{ identity: true, performance: true, parentView: false, financial: false }, { identity: true, performance: true, parentView: false, financial: false }],
    a1: [/Caterham School/, /University College School/, /125427/, /100065/] },
  { name: 'b2-redriff-vs-reigate', spec: spec2, alias: {}, calls: ['call1', 'call2'],
    manifest: [{ identity: true, performance: true, parentView: true, financial: true }, { identity: true, performance: true, parentView: true, financial: true }],
    a1: [/Redriff Primary/, /Reigate School/, /137648/, /145217/] },
  { name: 'b3-se16-area', spec: spec3, alias: {}, calls: ['call2'], manifest: [], a1: null },
  { name: 'b4-southwark-backup', spec: null, alias: {}, calls: ['call2'], manifest: [], a1: null },
];

describe.each(MATRIX)('$name', (m) => {
  let r;
  beforeAll(async () => { r = await run(m.name); }, SLOW);

  test('completes with the header from model call 1 (single-call branches: from the one call)', () => {
    expect(r.statusCode).toBe(200);
    expect(r.body.status).toBe('completed');
    expect(r.body.title).toBe('Scripted title');
    if (m.name === 'b3-se16-area') {
      // Branch 3: the scorecard is COMPUTED from the school table and a Reality check follows the model's headline
      expect(r.body.summary).toMatch(/^Scripted summary\.\n\n\*\*Reality check\*\*\n- /);
      expect(r.body.scorecard.map(x => x.dimension)).toEqual(['State primary depth', 'State secondary depth', 'Schools with entry criteria', 'Access realism (secondary)', 'Evidence quality', 'Private options']);
    } else {
      expect(r.body.summary).toBe('Scripted summary.');
      expect(r.body.scorecard).toHaveLength(2);
      expect(r.body.scorecard[0]).toMatchObject({ dimension: 'Inspection', rating: 'strong' });
    }
  });

  test(`makes the model calls in order: ${m.calls.join(' → ')}`, () => {
    expect(r.modelCalls).toEqual(m.calls);
  });

  test('calls no government URL that the cassette lacks (no new, untested dependency)', () => {
    expect(r.unmatched).toEqual([]);
  });

  test('no table is a bare header: every table has at least one data row', () => {
    const bare = [];
    for (const sec of r.body.sections) {
      const lines = (sec.body ?? '').split('\n').map(l => l.trim());
      lines.forEach((l, i) => {
        const isHeader = /^\|.+\|$/.test(l) && /^\|[\s|:-]+\|$/.test(lines[i + 1] ?? '') && !/^\|[\s|:-]+\|$/.test(l);
        if (isHeader && !/^\|.+\|$/.test(lines[i + 2] ?? '') ) bare.push(`${sec.heading}: ${l}`);
      });
    }
    expect(bare).toEqual([]);
  });

  if (m.manifest.length) {
    test('govuk_manifest shows which sources returned data (the log that exposed the Part A outage)', () => {
      expect(r.manifests).toHaveLength(m.manifest.length);
      m.manifest.forEach((want, i) => expect(r.manifests[i]).toMatchObject(want));
    });
  }

  if (m.a1) {
    test('A1 identity table carries the resolved school(s)', () => {
      const a1 = get(r.body, /^A1\./);
      for (const re of m.a1) expect(a1.body).toMatch(re);
    });
  }

  if (m.a3Has) {
    test('A3 shows the right key stage(s), and only those', () => {
      const a3 = get(r.body, /^A3\. Academic/);
      for (const t of m.a3Has) expect(a3.body).toContain(t);
      for (const t of m.a3Not) expect(a3.body).not.toContain(t);
    });
  }

  if (m.spec) {
    test('the merged page follows the wiremock spec: known sections, in spec order', () => {
      const numbered = r.body.sections.filter(s => !UNNUMBERED.has(s.heading));
      const alias = m.name.startsWith('b2-') ? (id) => (/^A3\.\d+$/.test(id) ? 'A3.1' : undefined) : m.alias;
      expect(clean(checkAgainstSpec(numbered, m.spec, { alias }))).toEqual({ unknown: [], wrongOwner: [], outOfOrder: [] });
      expect(r.body.sections.filter(s => !headingId(s.heading) && !UNNUMBERED.has(s.heading)).map(s => s.heading)).toEqual([]);
    });
  }
});

describe('Part dividers (rendered by the front end from _partLabel)', () => {
  test.each(['b1-redriff-primary', 'b2-caterham-vs-ucs'])('%s: one divider each for Parts A, B and C, on A1, B1 and C1', async (name) => {
    const { body } = await run(name);
    const labelled = body.sections.filter(s => s._partLabel);
    expect(labelled.map(s => s._partLabel)).toEqual(['Part A — Official Record', 'Part B — Independent Research', 'Part C — Verdict & Synthesis']);
    expect(labelled.map(s => s.heading.slice(0, 2))).toEqual(['A1', 'B1', 'C1']);
  });

  // KNOWN DEFECT (TECH_DEBT TD-029): the Branch 3 handler labels the AI's A1 "Part A — Official Record" and then
  // labels the server-rendered A2 the same, so the divider is drawn twice in a row. Remove `.failing` when fixed.
  test.failing('Branch 3 draws the Part A divider once', async () => {
    const { body } = await run('b3-se16-area');
    expect(body.sections.filter(s => s._partLabel === 'Part A — Official Record')).toHaveLength(1);
  });
});

describe('Branch 2 phase dividers survive the whole pipeline', () => {
  test('Caterham vs UCS: Secondary (KS4) then Sixth form (KS5), once each', async () => {
    const { body } = await run('b2-caterham-vs-ucs');
    expect(body.sections.filter(s => s._phaseLabel).map(s => s._phaseLabel)).toEqual(['Secondary — Key Stage 4 (GCSE)', 'Sixth form — Key Stage 5 (A-level)']);
  });
  test('Redriff vs Reigate (mixed phase): Primary, then Secondary', async () => {
    const { body } = await run('b2-redriff-vs-reigate');
    expect(body.sections.filter(s => s._phaseLabel).map(s => s._phaseLabel)).toEqual(['Primary — Key Stage 2', 'Secondary — Key Stage 4 (GCSE)']);
  });
});

describe('Branch 2 writes an observation under every table (spec: "data table, then its observation")', () => {
  test('A2, A3, A4, A7 each have an Observations section after their tables', async () => {
    const { body } = await run('b2-caterham-vs-ucs');
    const ids = body.sections.map(s => headingId(s.heading));
    for (const id of ['A2.obs', 'A3.obs', 'A4.obs', 'A7.obs']) expect(ids).toContain(id);
  });
});

describe('Branch 2: tables with no figures are named in ONE line, through the whole pipeline', () => {
  test('Caterham vs UCS: the real A3 tables ascend, and the tables with no figures are all named in one line after them (none drawn as an empty entry)', async () => {
    const { body } = await run('b2-caterham-vs-ucs');
    const real = body.sections.filter(s => /^A3\.\d+\./.test(s.heading));
    const nums = real.map(s => Number(s.heading.match(/^A3\.(\d+)/)[1]));
    expect(nums).toEqual([...nums].sort((a, b) => a - b));
    expect(real.every(s => !s._empty)).toBe(true);                                 // no empty entry between the real tables
    const line = body.sections.filter(s => s._empty);
    expect(line).toHaveLength(1);
    expect(line[0].heading).toBe('A3. Not published for these schools');
    expect(line[0].body).toMatch(/^_No figures for these schools in: [^|\n]+\._$/);
    const missing = [...line[0].body.matchAll(/A3\.(\d+) /g)].map(m => Number(m[1]));
    expect(missing.length).toBeGreaterThanOrEqual(2);                              // at least A3.13 and A3.15
    // every number 1..17 is either a real table or named in the line (nothing silently vanishes)
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]) expect(nums.includes(n) || missing.includes(n)).toBe(true);
    expect(body.sections.indexOf(line[0])).toBeGreaterThan(body.sections.indexOf(real.at(-1)));     // after the last real table
  });

  test('A3.12 (A-level progress) is no longer empty for these two schools: the DfE publishes it (it was the KS5 gap)', async () => {
    const { body } = await run('b2-caterham-vs-ucs');
    const a312 = body.sections.find(s => /^A3\.12\./.test(s.heading));
    expect(a312).toBeDefined();
    expect(a312.body).toMatch(/Progress score \(VA\)/);
    expect(a312.body).toMatch(/Progress band \| (Well above average|Above average|Average|Below average|Well below average)/);
  });

  test('A3.14: the national figure for advanced maths is shown (it read the wrong key, so it never was)', async () => {
    const { body } = await run('b2-caterham-vs-ucs');
    expect(body.sections.find(s => /^A3\.14\./.test(s.heading)).body).toMatch(/% achieving advanced maths \|[^\n]*\| 30% \|/);
  });

  test('A4: independent schools get NO "near 0%" free-school-meals claim; with no state school in the comparison the row is gone', async () => {
    const { body } = await run('b2-caterham-vs-ucs');
    const a4 = body.sections.find(s => /^A4\. Intake/.test(s.heading)).body;
    expect(a4).not.toMatch(/near 0%|indep/i);
    expect(a4).not.toMatch(/FSM eligible/);
    expect(a4).toMatch(/\| Pupils on roll \| 1029 \| 1297 \|/);                  // the table stays: pupils on roll, as in Branch 1
  });
});

describe('Branch 1: missing A3 sub-tables are marked, through the whole pipeline', () => {
  const markers = (body) => body.split('\n').flatMap((l, i, a) => (/^_(No data available for this school|Not published for independent schools)\._$/.test(l) ? [`${a[i - 1].replace(/\*/g, '')} -> ${l}`] : []));

  test('Redriff (primary, EES data): the KS2 gaps are named — and no secondary/sixth-form heading or marker appears', async () => {
    const { body } = await run('b1-redriff-primary');
    const m = markers(get(body, /^A3\. Academic/).body);
    expect(m).toEqual(expect.arrayContaining(['Cohort -> _No data available for this school._', 'Progress (KS1 to KS2) — 2022/23 -> _No data available for this school._']));
    expect(m.join('\n')).not.toMatch(/Progress 8|A-level|Post-16/);
  });

  test('Caterham (independent): Progress 8 and post-16 destinations say "not published for independent schools"', async () => {
    const { body } = await run('b1-caterham-independent');
    const m = markers(get(body, /^A3\. Academic/).body);
    expect(m).toEqual(expect.arrayContaining([
      'Progress 8 -> _Not published for independent schools._',
      'Post-16 destinations -> _Not published for independent schools._',
    ]));
  });
});

describe('what the header model call is FED: a DfE suppression marker is "no data", never a score', () => {
  test.each(['b2-caterham-vs-ucs', 'b1-caterham-independent'])('%s: no 0.0% / "—%%" cell in the call-1 input', async (name) => {
    const { modelPayloads } = await run(name);
    const call1 = modelPayloads.find(p => p?.tool_choice === 'none');
    const text = `${call1.instructions ?? ''}\n${typeof call1.input === 'string' ? call1.input : JSON.stringify(call1.input)}`;
    expect(text).not.toMatch(/\|\s*0(\.0)?%?\s*\|/);        // "| 0.0% |" would read as a real, terrible score
    expect(text).not.toMatch(/—%/);
  });
});

describe('what the header model is told about independent schools', () => {
  const call1Text = async (name) => { const { modelPayloads } = await run(name); const c = modelPayloads.find(p => p?.tool_choice === 'none'); return `${c.instructions ?? ''}\n${typeof c.input === 'string' ? c.input : JSON.stringify(c.input)}`; };

  test.each(['b1-caterham-independent', 'b2-caterham-vs-ucs'])('%s: told not to rate or rank on GCSE figures', async (name) => {
    const t = await call1Text(name);
    expect(t).toMatch(/GCSE-based figures here .* EXCLUDE IGCSEs/);
    expect(t).toMatch(/never rate, rank or pick a winner on Attainment 8/);
  });
  test.each(['b1-redriff-primary', 'b1-reigate-secondary', 'b2-redriff-vs-reigate'])('%s (state schools): no such note', async (name) => {
    expect(await call1Text(name)).not.toMatch(/EXCLUDE IGCSEs/);
  });
});

describe('census and leavers\' destinations reach the page (TD-030): real EES data, whole pipeline', () => {
  const row = (body, label) => (body.split('\n').find(l => l.startsWith(`| ${label}`)) ?? '').split('|').slice(2, -1).map(c => c.trim());

  test('Branch 1, state secondary (Reigate): A4 has the pupil roll, FSM and EAL from the school census; A3 shows the 2024 leavers', async () => {
    const { body } = await run('b1-reigate-secondary');
    const a4 = get(body, /^A4\. Intake/).body;
    expect(a4).toMatch(/\| Pupils on roll \| 1252 \|/);
    expect(a4).toMatch(/\| Free School Meals \(FSM\) eligible \| 20\.3% \|/);
    expect(a4).toMatch(/\| English as Additional Language \(EAL\) pupils \| 7\.5% \|/);
    const a3 = get(body, /^A3\. Academic/).body;
    expect(a3).toContain('**Post-16 destinations (2024 leavers)**');
    expect(a3).toMatch(/\| % sustained education or employment \| 92\.7% \|/);
  });

  test('Branch 1, independent (Caterham): A4 is no longer empty (pupil roll), and A3 gives 85.8% to higher education', async () => {
    const { body } = await run('b1-caterham-independent');
    expect(get(body, /^A4\. Intake/).body).toMatch(/\| Pupils on roll \| 1029 \|/);
    expect(get(body, /^A4\. Intake/).body).not.toContain('No intake or cohort data');
    const a3 = get(body, /^A3\. Academic/).body;
    expect(a3).toMatch(/\| % to higher education \| 85\.8% \|/);
    expect(a3).toMatch(/\| % to any sustained destination \| 89\.5% \|/);
  });

  test('Branch 2, Caterham vs UCS: pupils on roll in A1 for BOTH (was a dash), and higher-education destinations in A3.14 with the leaver year', async () => {
    const { body } = await run('b2-caterham-vs-ucs');
    expect(row(get(body, /^A1\./).body, 'Pupils on roll').slice(0, 2)).toEqual(['1029', '1297']);
    const a314 = body.sections.find(s => /^A3\.14\./.test(s.heading)).body;
    expect(row(a314, '% to higher education (2024 leavers)').slice(0, 2)).toEqual(['85.8%', '75.4%']);
  });

  test('Branch 2, Redriff vs Reigate: A4 uses the census for FSM and EAL, and the destinations section carries the leaver year', async () => {
    const { body } = await run('b2-redriff-vs-reigate');
    const a4 = body.sections.find(s => /^A4\. Intake/.test(s.heading)).body;
    expect(row(a4, 'FSM eligible %').slice(0, 2)).toEqual(['22.4%', '20.3%']);
    expect(row(a4, 'EAL %').slice(0, 2)).toEqual(['64.0%', '7.5%']);
    const dest = body.sections.find(s => /^A3\.6\. Post-16 Destinations/.test(s.heading));
    expect(dest.body).toMatch(/\| % sustained education or employment \(2024 leavers\) \| — \| 92\.7% \|/);
  });

  test('exam data is still what the manifest means by "performance" (census and destinations do not count)', async () => {
    const { manifests } = await run('b1-caterham-independent');
    expect(manifests[0].performance).toBe(true);
  });
});

describe('Branch 3: the area table (real recorded data: postcode, walking routes, EES results, Ofsted pages)', () => {
  const a2Rows = (body) => get(body, /^A2\. Nearby/).body.split('\n').filter(l => l.startsWith('| **'))
    .map(l => { const c = l.split('|').slice(1, -1).map(x => x.trim()); return { name: c[0].replace(/\*\*/g, '').replace(/ \(.*$/, ''), phase: c[1], walk: c[2], inspection: c[3], results: c[4], overall: c[5] }; });

  test('lists every open school within a mile, ANY postcode district: schools in E1W and E14 are in; the old district filter dropped them', async () => {
    const rows = a2Rows((await run('b3-se16-area')).body);
    expect(rows.length).toBeGreaterThanOrEqual(25);
    for (const name of ["St Peter's London Docks CofE Primary School", 'Cyril Jackson Primary School', 'Bishop Challoner Catholic School']) expect(rows.map(r => r.name)).toContain(name);
  });

  test('sorted by phase (primary, then secondary, then the unscored), nearest walk first inside each', async () => {
    const rows = a2Rows((await run('b3-se16-area')).body);
    const rank = (r) => (/^Primary/.test(r.phase) ? 1 : /^Secondary/.test(r.phase) ? 2 : /^All-through/.test(r.phase) ? 3 : 5);
    expect(rows.map(rank)).toEqual([...rows.map(rank)].sort((a, b) => a - b));
    const mi = (r) => parseFloat(r.walk);
    const primaries = rows.filter(r => /^Primary/.test(r.phase));
    expect(primaries.map(mi)).toEqual([...primaries.map(mi)].sort((a, b) => a - b));
  });

  test('the river is not ignored: a school across the Thames is flagged ⚠ and sorts far down; nearby ones are not flagged', async () => {
    const rows = a2Rows((await run('b3-se16-area')).body);
    const peters = rows.find(r => /St Peter's London Docks/.test(r.name));
    expect(peters.walk).toMatch(/⚠$/);
    expect(parseFloat(peters.walk)).toBeGreaterThan(1.5);            // more than a mile and a half on foot, within a mile as the crow flies
    expect(rows.find(r => /^Redriff Primary/.test(r.name)).walk).not.toContain('⚠');
  });

  test('state and independent schools carry real bands (independents: inspection and A-level, never GCSE); special schools are listed but not scored', async () => {
    const rows = a2Rows((await run('b3-se16-area')).body);
    const redriff = rows.find(r => /^Redriff Primary/.test(r.name));
    expect(redriff.inspection).toMatch(/^Outstanding/);
    expect(redriff.results).toMatch(/^Strong \(reading, writing & maths \d+%\)$/);
    expect(redriff.overall).toBe('Strong');
    for (const r of rows.filter(x => /^Special/.test(x.phase))) expect(r.overall).toBe('not scored');
    const indep = rows.filter(x => /^Independent/.test(x.phase));
    expect(indep.length).toBeGreaterThan(0);
    for (const r of indep) { expect(r.overall).not.toBe('not scored'); expect(r.results).not.toMatch(/Attainment 8|GCSE/); }       // an independent school never shows a GCSE figure (IGCSEs)
    expect(rows.some(r => /^Secondary/.test(r.phase) && /Attainment 8 \d/.test(r.results))).toBe(true);
  });

  test('a stale Ofsted grade (more than six years old) is shown as out of date and not counted', async () => {
    const rows = a2Rows((await run('b3-se16-area')).body);
    const stale = rows.filter(r => /out of date/.test(r.inspection));
    expect(stale.length).toBeGreaterThan(0);
    for (const r of stale) expect(r.overall).toMatch(/\(results only\)|^—$/);
  });

  test('the secondary shortage is called out (only two secondary schools within a mile here)', async () => {
    expect(get((await run('b3-se16-area')).body, /^A2\. Nearby/).body).toMatch(/Only 2 secondary or all-through schools are within a mile/);
  });

  test('the model is handed the same table, with the detour spelled out, and told not to repeat or re-score it', async () => {
    const { modelPayloads } = await run('b3-se16-area');
    const text = modelPayloads[0].instructions;
    expect(text).toMatch(/Pre-fetched school table for SE16 5LQ/);
    expect(text).toMatch(/St Peter's London Docks CofE Primary School \(URN \d+\) \| Primary 3–11 \| walk [\d.]+ mi\/\d+ min \(LONG DETOUR/);
    expect(text).toMatch(/do NOT repeat or re-derive it/);
    expect(text).toMatch(/Do NOT run a web search to build a school list/);     // the prompt itself
  });

  test('the walk was routed in ONE request and the outcome is logged', async () => {
    const { logs } = await run('b3-se16-area');
    expect(logs.find(l => l.event === 'area_schools_walking')).toMatchObject({ available: true });
    expect(logs.find(l => l.event === 'area_schools_ok')).toMatchObject({ walkingAvailable: true, widened: false });
  });
});

describe('Branch 3: a critical headline and a computed scorecard (the model\'s own were too kind)', () => {
  const A3_WITH_CHILD_FIT = '| School | Academic | Access | Fit | Watch-out | Flag |\n|---|---|---|---|---|---|\n| Bacon\'s College | Good | Admissions not checked | Mainstream | none | 🟡 |\n| Child fit | — | — | Start with the nearby primaries. | — | 🟡 |';

  test('the scorecard is the COMPUTED one, whatever the model wrote', async () => {
    const r = await runScenario('b3-se16-area', { model: { analysis: { title: 'T', summary: 'SE16 is a good hunting ground for schools.', scorecard: [{ dimension: 'State secondary depth', rating: 'good', note: 'decent' }], sections: [{ heading: 'A1. Direct Answer', body: 'x', flag: 'none' }] } } });
    expect(r.body.scorecard.map(x => x.dimension)).toEqual(['State primary depth', 'State secondary depth', 'Schools with entry criteria', 'Access realism (secondary)', 'Evidence quality', 'Private options']);
    expect(r.body.scorecard.find(x => x.dimension === 'State secondary depth').rating).toBe('mixed');      // 1 of 2 secondaries here is open-access, Good and evidenced
    expect(r.body.scorecard.every(x => /\d/.test(x.note) || /No /.test(x.note))).toBe(true);                // notes carry numbers
  }, SLOW);

  test('the optimistic headline is kept but a plain-English Reality check follows it, in the summary', async () => {
    const r = await runScenario('b3-se16-area', { model: { analysis: { title: 'T', summary: 'SE16 is a good hunting ground for schools.', scorecard: [], sections: [{ heading: 'A1. Direct Answer', body: 'x', flag: 'none' }] } } });
    // paragraphs and bullets, not one run-on paragraph: the verdict, a blank line, then a bulleted Reality check
    const [lead, ...rest] = r.body.summary.split('\n\n');
    expect(lead).toBe('SE16 is a good hunting ground for schools.');
    expect(rest.join('\n\n')).toMatch(/^\*\*Reality check\*\*\n- \d+ of \d+ state primaries[^\n]*\n- For secondary the picture is thinner[^\n]*\n- Only \d+ of \d+ state schools have a graded Ofsted inspection[^\n]*results are attainment, not progress/);
  }, SLOW);

  test('Child fit leaves the A3 table and becomes its own line (the model-written grid, shortlist off)', async () => {
    const r = await runScenario('b3-se16-area', { env: { FEATURES: 'branch.3.shortlist:off' }, model: { analysis: { title: 'T', summary: 's', scorecard: [], sections: [{ heading: 'A1. Direct Answer', body: 'x', flag: 'none' }, { heading: 'A3. Quick Comparison Grid', body: A3_WITH_CHILD_FIT, flag: 'none' }] } } });
    const a3 = r.body.sections.find(s => /^A3\./.test(s.heading)).body;
    expect(a3.split('\n').filter(l => /^\|\s*child fit/i.test(l))).toEqual([]);
    expect(a3).toMatch(/\n\n\*\*Child fit:\*\* Start with the nearby primaries\.$/);
  }, SLOW);

  test('the model is handed the computed assessment and the RESTRICTED flags, and told to agree with them', async () => {
    const { modelPayloads } = await run('b3-se16-area');
    const text = modelPayloads[0].instructions;
    expect(text).toMatch(/## Computed area assessment \(fixed rules; your summary, A1, A4 and C1 MUST agree/);
    expect(text).toMatch(/- State secondary depth: MIXED\./);
    expect(text).toMatch(/Be critical\. A child's future depends on this/);
    expect(text).toMatch(/Never call an area "good", "solid" or "workable" where it says MIXED or WEAK/);
  });
});

describe('Branch 3: B2 Crime & Safety from Police UK (real recorded responses)', () => {
  const b2 = async () => (await run('b3-se16-area')).body.sections.find(x => /^B2\./.test(x.heading));

  test('a category table with real counts for the newest three months, the total, and a six-month trend', async () => {
    const body = (await b2()).body;
    expect(body).toMatch(/^Crimes recorded by the police within about a mile of SE16 5LQ, Jul–Sep 2026 \(3 months\)\./);
    expect(body).toMatch(/\| Violence and sexual offences \| 959 \| 26% \|/);
    expect(body).toMatch(/\| Anti-social behaviour \| 911 \| 25% \|/);
    expect(body).toContain('| **All recorded crime** | **3,643** | 100% |');
    expect(body).toMatch(/Last 6 months, month by month: Apr 1,119 · May 1,195 · Jun 1,130 · Jul 1,301 · Aug 1,285 · Sep 1,057 \(-6% from Apr to Sep\)/);
  });

  test('the section says plainly that these are counts, not rates', async () => {
    expect((await b2()).body).toMatch(/\*\*counts, not rates\*\*/);
  });

  test('the model is given the crime facts and told to make no other claim (it used to invent them)', async () => {
    const { modelPayloads } = await run('b3-se16-area');
    expect(modelPayloads[0].instructions).toMatch(/## Crime \(Police UK; already shown to the user as section B2\)\n3643 crimes recorded within about a mile/);
    expect(modelPayloads[0].instructions).toMatch(/make no other claim about crime/);
  });

  test('Branch 1 and 2 reports do not ask Police UK at all (no wasted requests)', async () => {
    const r = await run('b1-redriff-primary');
    expect(r.unmatched.filter(u => /data\.police\.uk/.test(u))).toEqual([]);
  });
});

describe('B1 Area Profile: census facts from Nomis (real recorded responses) and no dash cells', () => {
  const b1 = async () => (await run('b3-se16-area')).body.sections.find(x => /^B1\./.test(x.heading)).body;

  test('the first table (postcode, area, MSOA, LSOA) HAS a header and a separator row: without them the page showed raw pipes', async () => {
    const lines = (await b1()).split('\n');
    expect(lines.slice(0, 2)).toEqual(['| Location | Value |', '|---|---|']);
    expect(lines[2]).toMatch(/^\| Postcode \| SE16 5LQ \|$/);
    expect(lines.slice(2, 6).map(l => l.split('|')[1].trim())).toEqual(['Postcode', 'Area', 'MSOA', 'LSOA']);
  });

  test('the deprivation table has one decile column and NO "—" cells (they made the domain rows look like missing data)', async () => {
    const t = await b1();
    expect(t).toContain('| Deprivation | England decile (1 = most deprived, 10 = least) |');
    expect(t).toMatch(/\| Overall \(score [\d.]+, rank [\d,]+ of England's neighbourhoods\) \| \d+ \(/);
    expect(t).toMatch(/\| Income deprivation \| \d+ \|/);
    expect(t).not.toMatch(/\| — \|/);
  });

  test('who lives here: age, qualifications, housing and cars, from the 2021 Census at neighbourhood level', async () => {
    const t = await b1();
    expect(t).toMatch(/\| 5 to 14 \(school age\) \| 8\.1% \|/);
    expect(t).toMatch(/\| Level 4\+ \(degree and above\) \| 57\.7% \|/);
    expect(t).toMatch(/\| Private rented \| 37\.6% \|/);
    expect(t).toMatch(/\| No car or van \| 49\.9% \|/);
    expect(t).toMatch(/2021 snapshot of the immediate streets, not of any school catchment/);
  });

  test('Branch 2: the "% degree-level quals (area)" row is filled for BOTH schools (it was blank: Crystal Roof is blocked)', async () => {
    const a7 = (await run('b2-caterham-vs-ucs')).body.sections.find(x => /^A7\./.test(x.heading)).body;
    expect(a7.split('\n').find(l => l.startsWith('| % degree-level quals (area)')).split('|').slice(2, 4).map(c => c.trim())).toEqual(['47.6%', '73.4%']);
  });

  test('Branch 1: the area facts the model sees name the census source for the qualifications', async () => {
    const { modelPayloads } = await run('b1-caterham-independent');
    expect(modelPayloads.map(p => p.instructions ?? '').join('\n')).toMatch(/Qualifications \(Census 2021, neighbourhood \(LSOA\), via Nomis\): level 4\+ [\d.]+%/);
  });
});

describe('Branch 3: B4 Connectivity from the bundled station register (real recorded walking routes)', () => {
  const b4 = async () => (await run('b3-se16-area')).body.sections.find(x => /^B4\./.test(x.heading));
  const stationRows = (body) => body.split('\n').filter(l => /^\| \*\*/.test(l)).map(l => { const c = l.split('|').slice(1, -1).map(x => x.trim()); return { name: c[0].replace(/\*\*/g, ''), type: c[1], walk: c[2] }; });

  test('a real table of stations: Canada Water is the nearest by foot, sorted by walking time, never more than eight', async () => {
    const rows = stationRows((await b4()).body);
    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(rows.length).toBeLessThanOrEqual(8);
    expect(rows[0].name).toMatch(/Canada Water/);
    const mins = rows.map(r => parseInt(r.walk.match(/(\d+) min/)[1], 10));
    expect(mins).toEqual([...mins].sort((a, b) => a - b));
    expect(rows.some(r => r.type === 'Rail station')).toBe(true);
    expect(rows.some(r => /Underground, DLR or metro/.test(r.type))).toBe(true);
  });

  test('says what it does not know: no timetables, frequency, lines or journey times', async () => {
    expect((await b4()).body).toMatch(/\*\*Stations only\.\*\* No timetables, train frequencies, calling lines or journey times are available here/);
  });

  test('the model is told the nearest stations and that it has no service information', async () => {
    const { modelPayloads } = await run('b3-se16-area');
    expect(modelPayloads[0].instructions).toMatch(/## Stations \(already shown to the user as section B4\)\n- Canada Water/);
    expect(modelPayloads[0].instructions).toMatch(/NO timetables, service frequency, line information or journey times/);
  });

  test('the walking lookup for stations is its own logged request', async () => {
    const { logs } = await run('b3-se16-area');
    expect(logs.find(l => l.event === 'stations_walking')).toMatchObject({ available: true });
  });

  test('Branch 1 and 2 reports never touch the station register or the router for stations', async () => {
    const r = await run('b1-redriff-primary');
    expect(r.logs.some(l => l.event === 'stations_walking')).toBe(false);
  });
});

describe('Branch 3: the header summary and C1 (how the answer is laid out)', () => {
  test('the header is the verdict, a blank line, then a bulleted Reality check', async () => {
    const { body } = await run('b3-se16-area');
    const parts = body.summary.split('\n\n');
    expect(parts.length).toBeGreaterThanOrEqual(2);
    const rc = parts[parts.length - 1].split('\n');
    expect(rc[0]).toBe('**Reality check**');
    expect(rc.slice(1).every(l => l.startsWith('- '))).toBe(true);
    expect(rc).toHaveLength(4);
  });

  test('C1 ratings match the computed scorecard, whatever the model wrote', async () => {
    const C1 = '| Dimension | Rating | Note |\n|---|---:|---|\n| State primary depth | Weak | the model was wrong |\n| State secondary depth | Strong | the model was too kind |\n| Fallback strength | Good | model only |';
    const r = await runScenario('b3-se16-area', { model: { analysis: { title: 'T', summary: 's', scorecard: [], sections: [{ heading: 'C1. Area Assessment', body: C1, flag: 'none' }] } } });
    const body = r.body.sections.find(x => /^C1\./.test(x.heading)).body;
    const sc = Object.fromEntries(r.body.scorecard.map(x => [x.dimension, x.rating]));
    const cap = (s) => s[0].toUpperCase() + s.slice(1);
    expect(body).toContain(`| State primary depth | ${cap(sc['State primary depth'])} | the model was wrong |`);
    expect(body).toContain(`| State secondary depth | ${cap(sc['State secondary depth'])} | the model was too kind |`);
    expect(body).toContain('| Fallback strength | Good | model only |');
  }, SLOW);
});

const ADMISSIONS_ON = { FEATURES: 'branch.3.web_admissions:on' };      // the web research into admissions is OFF by default (features.js)

describe('Branch 3: C4 sources are written by the server; with web admissions research ON the model is required to search', () => {
  const c4 = async (opts) => (opts ? await runScenario('b3-se16-area', opts) : await run('b3-se16-area')).body.sections.find(x => /^C4\./.test(x.heading));

  test('web admissions research ON: the model is REQUIRED to use web search (it skipped it when allowed, and then cited nothing)', async () => {
    const { modelPayloads } = await runScenario('b3-se16-area', { env: ADMISSIONS_ON });
    expect(modelPayloads[0].tool_choice).toBe('required');
  }, SLOW);

  test('Branch 1 keeps tool_choice auto: only Branch 3 pays for mandatory research', async () => {
    const { modelPayloads } = await run('b1-redriff-primary');
    expect(modelPayloads.every(p => p.tool_choice !== 'required')).toBe(true);
  });

  test('the sources list names the government sources that fed the tables, with links, including NaPTAN and the router', async () => {
    const body = (await c4()).body;
    for (const n of ['Get Information About Schools', 'Police UK', 'Census 2021 via Nomis', 'NaPTAN', 'OpenStreetMap routing']) expect(body).toContain(n);
  });

  test('web admissions research ON but the model retrieved no web pages: C4 says admissions were NOT checked', async () => {
    expect((await c4({ env: ADMISSIONS_ON })).body).toMatch(/none\. The AI retrieved no web pages for this answer, so admissions rules were NOT checked/);
  }, SLOW);

  test('web admissions research OFF (the default): C4 says it is switched off and to read each school\'s own policy', async () => {
    expect((await c4()).body).toMatch(/Secondary Sources:\*\* none\. Web research is switched off for this report, so admissions rules are NOT checked here: read each school's own admissions policy/);
  });

  test('a made-up C4 from the model is replaced', async () => {
    const r = await runScenario('b3-se16-area', { model: { analysis: { title: 'T', summary: 's', scorecard: [], sections: [{ heading: 'C4. Sources', body: 'https://www.madeup-primary.org.uk/admissions', flag: 'none' }] } } });
    const body = r.body.sections.find(x => /^C4\./.test(x.heading)).body;
    expect(body).not.toContain('madeup-primary');
    expect(body).toContain('Get Information About Schools');
  }, SLOW);
});

describe('Branch 3: B2 compares the crime count with nearby areas (real recorded Police UK and postcodes.io responses)', () => {
  const b2 = async () => (await run('b3-se16-area')).body.sections.find(x => /^B2\./.test(x.heading)).body;
  const rows = (t) => t.split('\n').filter(l => l.startsWith('| ') && !/^\| (Area|Category)/.test(l) && !l.startsWith('|---'));

  test('a short comparison table follows the trend line: busiest two, here, quietest two, with the % difference', async () => {
    const t = await b2();
    expect(t).toMatch(/\*\*Compared with nearby areas\.\*\* \d of \d nearby areas recorded more crime than here and \d fewer, over the same months\./);
    const i = t.indexOf('| Area | Crimes | Compared with here |');
    expect(i).toBeGreaterThan(t.indexOf('month by month'));
    const cmp = t.slice(i).split('\n').filter(l => l.startsWith('| ') && !l.startsWith('| Area'));
    expect(cmp.length).toBeGreaterThanOrEqual(3);
    expect(cmp.length).toBeLessThanOrEqual(5);
    const here = cmp.find(l => l.includes('**Here (SE16 5LQ)**'));
    expect(here).toContain('| **3,643** | — |');
    const counts = cmp.map(l => Number(l.split('|')[2].replace(/[^\d]/g, '')));
    expect(counts).toEqual([...counts].sort((a, b) => b - a));                       // sorted busiest first
    expect(cmp.filter(l => !l.includes('Here')).every(l => /\| [+-]\d+% \|$/.test(l))).toBe(true);
  });

  test('neighbours are named by real wards and districts, with the direction', async () => {
    expect(await b2()).toMatch(/\| [A-Z][^|]+, (Southwark|Tower Hamlets|Greenwich|Lewisham)[^|]* \((north|north-east|east|south-east|south|south-west|west|north-west)\) \|/);
  });

  test('says it is position, not safety, and that busy centres always look busier', async () => {
    expect(await b2()).toMatch(/Busy town and city centres always look busier.*not which area is safer/);
  });

  test('the comparison took one logged lookup of eight ring points', async () => {
    const { logs } = await run('b3-se16-area');
    expect(logs.find(l => l.event === 'crime_nearby')).toMatchObject({ points: 8 });
  });

  test('the model is given the relative position and told it may never say "safe"', async () => {
    const { modelPayloads } = await run('b3-se16-area');
    expect(modelPayloads[0].instructions).toMatch(/Nearby areas, measured the same way \(shown as part of B2\): \d of \d recorded more crime than here; busiest .+, quietest .+\. You may say where this area sits relative to its neighbours, never that it is safe\./);
  });

  test('Branch 3 still says plainly the numbers are counts, not rates, and that there is no per-head rate', async () => {
    expect(await b2()).toMatch(/\*\*counts, not rates\*\*.*we have no per-head rate\./);
  });
});

describe('Branch 3: every distance says where it is measured from', () => {
  test('A2 opens with the starting point, in italics, before anything else', async () => {
    const a2 = (await run('b3-se16-area')).body.sections.find(x => /^A2\./.test(x.heading)).body;
    expect(a2.split('\n')[0]).toBe('_Everything on this page is measured from the centre of SE16 5LQ, the postcode you gave._');
  });
  test('B2 and B4 name the same postcode', async () => {
    const { body } = await run('b3-se16-area');
    expect(body.sections.find(x => /^B2\./.test(x.heading)).body).toContain('within about a mile of SE16 5LQ');
    expect(body.sections.find(x => /^B4\./.test(x.heading)).body).toContain('stations to SE16 5LQ');
  });
});

describe('Branch 3: ONE walking-route request per search (the free router holds a second request for about 10 s, so two meant one table always fell back)', () => {
  test('exactly one request goes to the router, and it carries every school AND the stations', async () => {
    const { requested, body, logs } = await run('b3-se16-area');
    const router = requested.filter(u => /routing\.openstreetmap\.de/.test(u));
    expect(router).toHaveLength(1);
    const dests = (router[0].match(/;/g) || []).length;
    const schools = logs.find(l => l.event === 'area_schools_walking').requested;
    const stations = logs.find(l => l.event === 'stations_walking').requested;
    expect(dests).toBe(schools + stations);
    expect(dests).toBeGreaterThan(30);
  });

  test('both tables get real walking times from it: no fallback note anywhere', async () => {
    const { body, logs } = await run('b3-se16-area');
    for (const h of [/^A2\./, /^B4\./]) expect(get(body, h).body).not.toMatch(/Straight-line distances/);
    expect(logs.find(l => l.event === 'area_schools_walking')).toMatchObject({ available: true });
    expect(logs.find(l => l.event === 'stations_walking')).toMatchObject({ available: true, ok: 14 });
    expect(get(body, /^B4\./).body).toMatch(/\| \*\*Canada Water\*\* \| Rail station \| 0\.\d mi · \d+ min/);
  });

  test('the schools count in the log is the SCHOOLS that got a walk, not the whole shared result', async () => {
    const { logs } = await run('b3-se16-area');
    const w = logs.find(l => l.event === 'area_schools_walking');
    expect(w.ok).toBeLessThanOrEqual(w.requested);
  });
});


describe('Branch 3: A3 Child fit and A4 Weaknesses, in the exact shapes the live model produced (the model-written grid, shortlist off)', () => {
  const run3 = (sections) => runScenario('b3-se16-area', { env: { FEATURES: 'branch.3.shortlist:off' }, model: { analysis: { title: 'T', summary: 's', scorecard: [], sections } } });
  const A3_LIVE = "| School | Academic | Access | Fit | Watch-out | Flag |\n|---|---|---|---|---|---|\n| Redriff Primary, City of London Academy | Strong — KS2 RWM expected 89% | Admissions not checked | Parent prioritising a very strong results school | None found in the data | 🟢 |\n| Bacon's College | Good — Attainment 8 49.4 | Admissions not checked | General secondary option | Results are decent but not standout | 🟡 | **Child fit:** For a typical child needing an open-access state place, the primary landscape is the best part of this area; secondary choices are much more conditional.";

  test('A3: Child fit run onto the last row comes out as its own paragraph UNDER the table, and every table line is a complete row', async () => {
    const r = await run3([{ heading: 'A3. Quick Comparison Grid', body: A3_LIVE, flag: 'none' }]);
    const body = r.body.sections.find(x => /^A3\./.test(x.heading)).body;
    const lines = body.split('\n');
    const table = lines.filter(l => l.startsWith('|'));
    expect(table).toHaveLength(4);                                                       // header, separator, two schools
    expect(table.every(l => l.trim().endsWith('|'))).toBe(true);
    expect(lines.at(-1)).toMatch(/^\*\*Child fit:\*\* For a typical child/);
    expect(lines.at(-2)).toBe('');                                                       // a blank line, so it is a paragraph and not another row
    expect(body).not.toMatch(/\| \*\*Child fit/);
  }, SLOW);

  test('A4: "Weaknesses:" run onto the last strength starts its own line', async () => {
    const r = await run3([{ heading: 'A4. Strengths & Weaknesses', body: 'Strengths:\n- Real depth at primary level.\n- Transport is practical enough. Weaknesses:\n- Secondary depth is the main weakness.', flag: 'none' }]);
    expect(r.body.sections.find(x => /^A4\./.test(x.heading)).body).toBe('Strengths:\n- Real depth at primary level.\n- Transport is practical enough.\n\nWeaknesses:\n- Secondary depth is the main weakness.');
  }, SLOW);
});

describe('Branch 1: C1 and C2 in the exact shapes the live model produced', () => {
  const C1 = '| Dimension | Evidence level | Notes |\n|---|---|---|\n| **Academic / high-attainment focus** | Strong | Key Stage 2 outcomes are far above national and the school keeps that level year to year. |\n| Faith / values-driven | Not evident | No faith character is indicated in the evidence. |\n\n| A child who likes challenge, clear routines and being pushed to do well will do well here.  A child who needs a very low-pressure environment, or whose family is looking for specialist support around complex Special Educational Needs, should look elsewhere.';
  const C2 = '**Reasons to choose this school:**\n- Outstanding inspection outcome.\n- Diverse intake and a curriculum that connects to the local community. **Reasons to think twice:**\n- The school’s finances are in deficit and reserves are negative.\n- If your child needs intensive specialist support, this is not clearly the right setting. For your child, this school is a strong fit because it combines high standards with a positive community culture.';
  const run1 = () => runScenario('b1-redriff-primary', { model: { analysis: { sections: [{ heading: 'C1. School Character — Who Thrives Here (and Who Should Look Elsewhere)', body: C1, flag: 'none' }, { heading: 'C2. Pros and Cons', body: C2, flag: 'none' }] } } });

  test('C1: the "who thrives here" paragraph has no leading table pipe (the page drew a vertical line), and the table is intact', async () => {
    const body = (await run1()).body.sections.find(x => /^C1\./.test(x.heading)).body;
    const lines = body.split('\n');
    const last = lines.at(-1);
    expect(last).toMatch(/^A child who likes challenge, clear routines and being pushed to do well will do well here\. A child who needs/);
    expect(lines.at(-2)).toBe('');
    expect(lines.filter(l => l.startsWith('|')).every(l => l.trim().endsWith('|'))).toBe(true);
  }, SLOW);

  test('C2: "Reasons to think twice" is its own heading (not indented inside the last bullet) and the closing fit sentence is its own paragraph', async () => {
    const body = (await run1()).body.sections.find(x => /^C2\./.test(x.heading)).body;
    const lines = body.split('\n');
    expect(lines).toContain('**Reasons to think twice:**');
    expect(lines.indexOf('**Reasons to think twice:**')).toBeGreaterThan(0);
    expect(lines[lines.indexOf('**Reasons to think twice:**') - 1]).toBe('');
    expect(lines.filter(l => l.startsWith('- ')).every(l => !/\*\*Reasons to/.test(l))).toBe(true);
    expect(lines.at(-1)).toMatch(/^For your child, this school is a strong fit because/);
    expect(lines.at(-2)).toBe('');
  }, SLOW);
});

describe('Branch 1, independent school (recorded Caterham): fixes found by cross-checking a live Reigate Grammar report against its sources', () => {
  const sec = async (re) => (await run('b1-caterham-independent')).body.sections.find(x => re.test(x.heading));

  test('A-level progress shows the DfE\'s score with its range and the band IN WORDS (it said "no data", and the old data stored the band as a bare code)', async () => {
    const a3 = (await sec(/^A3\. Academic/)).body;
    expect(a3).toMatch(/\| Progress score \(VA\) \| 0\.26 \(CI: 0\.17 to 0\.36\) \| 0 \|/);
    expect(a3).toMatch(/\| Progress band \| Above average \| — \|/);
    expect(a3).not.toMatch(/\| Progress band \| \d \|/);
  });
  test('average A-level grade and best-3 grade are filled in (they were dashes)', async () => {
    const a3 = (await sec(/^A3\. Academic/)).body;
    expect(a3).toMatch(/\| Average A-level grade \| A- \| B- \|/);
    expect(a3).toMatch(/\| Best 3 A-levels — grade \| A \| — \|/);
    expect(a3).toMatch(/\| Total 16–18 students \| 176 \| — \|/);
  });
  test('results over time: average points for all four years, not just the last two', async () => {
    const a3 = (await sec(/^A3\. Academic/)).body;
    expect(a3).toMatch(/\| Average points \| 49\.3 \| 45\.85 \| 48\.8 \| 48\.16 \|/);
    expect(a3).toMatch(/\| Average grade \| [^|]*\| [^|]*\| [^|]*\| A- \|/);
  });

  test('A1: phase worked out from the ages (the register says "Not applicable"), the admissions policy as the register gives it, and boarding from the register', async () => {
    const a1 = (await sec(/^A1\./)).body;
    expect(a1).toContain('| Phase and age range | Secondary with sixth form (ages 10–19) |');
    expect(a1).toContain('| Admissions policy | Selective |');
    expect(a1).toContain('| Boarding | Boarding school |');
    expect(a1).not.toMatch(/Not applicable/);
  });
  test('the model is told the register\'s boarding fact (so it cannot call a day school "day and boarding")', async () => {
    const { modelPayloads } = await run('b1-caterham-independent');
    expect(modelPayloads.map(p => p.instructions).join('\n')).toMatch(/Boarders \(official register\): Boarding school/);
  });

  test('"What the School Needs to Improve" is green for an independent school (it was red whatever the ISI said)', async () => {
    expect((await sec(/Needs to Improve/)).flag).toBe('green');
  });

  test('A7: income now shown (the ONS figure, the Crystal Roof source is blocked), and every row says which area it covers', async () => {
    const a7 = (await sec(/^A7\. Area/)).body;
    expect(a7).toMatch(/\| Household income, mean gross per year \(the surrounding MSOA, about 7,000 residents\) \| £45,400 \|/);
    expect(a7).toMatch(/\| Median property price \(sales within 800 m, last 5 years\) \|/);
    expect(a7).toMatch(/\| Deprivation: Index of Multiple Deprivation decile for the school's neighbourhood \(LSOA; 1 = most deprived in England, 10 = least\) \| 10\/10 \|/);
    expect(a7).toMatch(/\| Ethnicity of residents \(Census 2021, the school's neighbourhood\) \|/);
    expect(a7).toMatch(/\| Adults with degree-level qualifications or above \(Census 2021, the school's neighbourhood\) \| 47\.6% \|/);
    expect(a7).toMatch(/_Each row covers a different area, and none is the school's catchment or its pupils\./);
  });

  test('the prompts carry the boarding rule and the area wording', async () => {
    const { modelPayloads } = await run('b1-caterham-independent');
    const all = modelPayloads.map(p => p.instructions).join('\n');
    expect(all).toMatch(/never say "the school sits in IMD decile 7"|never "the school sits in IMD decile 7"/);
    expect(all).toMatch(/Boarding: if the block gives the register's "Boarders" line, it is authoritative/);
    expect(all).toMatch(/\*\*Boarding:\*\* the pre-fetched block's "Boarders" line/);
  });
});

describe('Branch 1: the deprivation row and wording follow the data, not the model\'s reading of "10"', () => {
  test('the quick take is told which way the decile runs, in words; a misread scorecard row is corrected; the prose misread is logged', async () => {
    const r = await runScenario('b1-redriff-primary', { model: { quickTake: {
      title: 'T', summary: 'The area around the school is among the most deprived and the least deprived at once.',
      scorecard: [{ dimension: 'Neighbourhood deprivation', rating: 'unknown', note: 'misread' }, { dimension: 'Ofsted', rating: 'good', note: 'Good.' }],
    } } });
    const a7 = r.body.sections.find(x => /^A7\./.test(x.heading) && /Deprivation/.test(x.body)).body;
    const decile = Number(/\| (\d+)\/10 \|/.exec(a7)[1]);
    const row = r.body.scorecard.find(x => /deprivation/i.test(x.dimension));
    expect(row.rating).toBe(decile <= 3 ? 'weak' : decile <= 7 ? 'mixed' : 'good');
    expect(row.note).toContain(`IMD decile ${decile} of 10 (1 = most deprived, 10 = least deprived)`);
    expect(r.body.scorecard.find(x => x.dimension === 'Ofsted')).toEqual({ dimension: 'Ofsted', rating: 'good', note: 'Good.' });
    const qt = r.modelPayloads.find(p => /IMD decile \(1 = most deprived, 10 = LEAST deprived\)/.test(String(p.instructions)));
    expect(qt).toBeTruthy();
    expect(String(qt.instructions)).toContain(`${decile}/10: ${imdPlain(decile)}`);
    expect(String(qt.instructions)).toMatch(/A HIGH decile \(8-10\) is a positive/);
  }, SLOW);
});


// The model sometimes writes a section twice (live: every A-observation of one school appeared twice, 17 sections instead of 12).
// Scripted replies never do, so no other test saw it. Whatever the cause, an answer must not carry the same heading twice.
describe('no answer repeats a section heading', () => {
  test.each(SCENARIOS.map(sc => [sc.name]))('%s', async (name) => {
    const { body } = await run(name);
    const headings = (body.sections ?? []).map(x => String(x.heading ?? '').trim().toLowerCase()).filter(Boolean);
    const repeated = [...new Set(headings.filter((h, i) => headings.indexOf(h) !== i))];
    expect(repeated).toEqual([]);
  }, SLOW);
});

describe('Branch 3 with the shortlist on: only Child fit and Admissions notes survive from the model\'s A3', () => {
  test('a grid the model writes anyway is dropped; "A3. Child fit" and "A3. Admissions notes" stay, after the code-built A3', async () => {
    const r = await runScenario('b3-se16-area', { model: { analysis: { title: 'T', summary: 's', scorecard: [], sections: [
      { heading: 'A1. Direct Answer', body: 'x', flag: 'none' },
      { heading: 'A3. Quick Comparison Grid', body: '| School | Academic |\n|---|---|\n| Invented School | Strong |', flag: 'none' },
      { heading: 'A3. Child fit', body: '- Redriff suits a creative child.', flag: 'none' },
      { heading: 'A3. Admissions notes', body: '- Admissions not found.', flag: 'none' },
      { heading: 'A4. Strengths & Weaknesses', body: 'Strengths: x', flag: 'none' },
    ] } } });
    const headings = r.body.sections.map(x => x.heading);
    expect(headings.filter(h => /^A[1-4]\./.test(h))).toEqual(['A1. Direct Answer', 'A2. Nearby Schools', 'A3. Where to look first', 'A3. Child fit', 'A3. Admissions notes', 'A4. Strengths & Weaknesses']);
    expect(JSON.stringify(r.body)).not.toContain('Invented School');
  }, SLOW);
});

// The reader sees a plain `title` for every section: no A/B/C letter or number (owner feedback 2026-12-06), and an observations section is named after
// the section it comments on. The `heading` stays as the internal id the pipeline works with.
describe('every section carries a plain title', () => {
  test.each(SCENARIOS.map(sc => [sc.name]))('%s', async (name) => {
    const { body } = await run(name);
    for (const sec of body.sections ?? []) {
      expect(typeof sec.title).toBe('string');
      expect(sec.title).not.toMatch(/^(?:[ABC]\d+(?:\.\d+)*|\d+)\.\s/);                  // no "A3.", "B2.", "C1.", "2." in front
      if (/^A\d+\.\s*Observations?$/i.test(sec.heading)) expect(sec.title).toMatch(/ - Observations$/);
    }
  }, SLOW);

  test('Branch 1 reads "Inspection Outcomes - Observations", Branch 3 "Where to look first" (heading kept as the id)', async () => {
    const b1 = (await run('b1-redriff-primary')).body.sections;
    expect(b1.find(s => s.heading === 'A2. Observations').title).toBe('Inspection Outcomes - Observations');
    expect(b1.find(s => s.heading === 'A2. Inspection Outcomes').title).toBe('Inspection Outcomes');
    const b3 = (await run('b3-se16-area')).body.sections;
    expect(b3.find(s => s.heading === 'A3. Where to look first').title).toBe('Where to look first');
  }, SLOW);
});
