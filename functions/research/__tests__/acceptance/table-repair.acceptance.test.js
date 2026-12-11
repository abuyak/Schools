/**
 * ACCEPTANCE: a model-written table row with the wrong number of cells is repaired before the answer leaves the server (feedback ticket:
 * the Head-to-Head Verdict's "Destinations" row had 4 cells instead of 3).
 */
import { runScenario } from '../support/run-scenario.js';
import { AI_SECTIONS } from '../support/fake-model.js';

const SLOW = 120_000;
const BROKEN = ['| Dimension | Winner | By how much |', '|---|---|---|', '| Inspection | Redriff | Slightly |', '| Destinations | Reigate | Clearly | 31% go to grammar schools |', '', 'Overall, Reigate suits a child who wants selective routes.'].join('\n');

test('Branch 2: the Head-to-Head Verdict table has three cells in every row, and the verdict paragraph is untouched', async () => {
  const sections = AI_SECTIONS.prompt_branch_2.map(heading => ({ heading, body: /^C1\./.test(heading) ? BROKEN : `- Scripted text for ${heading}.`, flag: 'none' }));
  const r = await runScenario('b2-redriff-vs-reigate', { model: { analysis: { title: 'T', summary: 'S', scorecard: [{ dimension: 'Inspection', rating: 'strong', note: 'n' }], sections } } });
  const c1 = r.body.sections.find(s => /Head-to-Head Verdict/.test(s.heading));
  const rows = c1.body.split('\n').filter(l => l.trim().startsWith('|'));
  expect(rows.length).toBe(4);
  for (const row of rows) expect(row.replace(/^\||\|$/g, '').split('|').length).toBe(3);
  expect(c1.body).toContain('| Destinations | Reigate | Clearly - 31% go to grammar schools |');         // nothing was lost
  expect(c1.body).toContain('Overall, Reigate suits a child who wants selective routes.');
}, SLOW);
