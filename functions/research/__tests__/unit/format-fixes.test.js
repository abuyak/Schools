/**
 * The small layout repairs for text the model writes (format-fixes.js), each in the shape seen live.
 */
import { splitRunOnLabels, splitClosingSentence, unpipeProse, tidySections, missingResearchParts, REQUIRED_RESEARCH, repairTableColumns, repairModelTables, removeSearchPageLinks, cleanModelSections, NO_FINDINGS, mergeSourceSections } from '../../format-fixes.js';

describe('splitRunOnLabels: a label run onto the end of the previous line starts its own paragraph', () => {
  const C2 = '**Reasons to choose this school:**\n- Outstanding inspection.\n- Diverse intake and a curriculum that connects to the local community. **Reasons to think twice:**\n- The school\'s finances are in deficit.';
  test('Branch 1 C2 as it was live: "**Reasons to think twice:**" glued to the last bullet (the page drew it indented inside that bullet)', () => {
    expect(splitRunOnLabels(C2, ['Reasons to choose this school', 'Reasons to think twice'])).toBe(
      '**Reasons to choose this school:**\n- Outstanding inspection.\n- Diverse intake and a curriculum that connects to the local community.\n\n**Reasons to think twice:**\n- The school\'s finances are in deficit.');
  });
  test('a label already on its own line (with or without a blank line before) is left exactly as it was', () => {
    const ok = '**Reasons to choose this school:**\n- a\n\n**Reasons to think twice:**\n- b';
    expect(splitRunOnLabels(ok, ['Reasons to think twice'])).toBe(ok);
    const tight = '- a\n**Reasons to think twice:**\n- b';
    expect(splitRunOnLabels(tight, ['Reasons to think twice'])).toBe(tight);
  });
  test('plain and bold labels, any case, with or without the colon', () => {
    expect(splitRunOnLabels('- a. Weaknesses:\n- b', ['Weaknesses'])).toBe('- a.\n\nWeaknesses:\n- b');
    expect(splitRunOnLabels('- a. **weaknesses**\n- b', ['Weaknesses'])).toBe('- a.\n\n**weaknesses**\n- b');
  });
  test('the same words inside a sentence are not touched (only a label that ends its line moves)', () => {
    const s = '- There are few reasons to think twice: mostly cost.';
    expect(splitRunOnLabels(s, ['Reasons to think twice'])).toBe(s);
  });
  test('a label with regex characters in it is matched literally', () => {
    expect(splitRunOnLabels('- a. Pros (and cons)\n- b', ['Pros (and cons)'])).toBe('- a.\n\nPros (and cons)\n- b');
  });
});

describe('splitClosingSentence: C2\'s closing "For your child, ..." is a paragraph, not the end of the last bullet', () => {
  test('as it was live', () => {
    const body = '**Reasons to think twice:**\n- The school\'s finances are in deficit.\n- If your child needs intensive specialist support, this is not clearly the right setting. For your child, this school is a strong fit because it combines high standards with a positive community culture.';
    expect(splitClosingSentence(body)).toBe('**Reasons to think twice:**\n- The school\'s finances are in deficit.\n- If your child needs intensive specialist support, this is not clearly the right setting.\n\nFor your child, this school is a strong fit because it combines high standards with a positive community culture.');
  });
  test('already its own paragraph, or no such sentence: unchanged', () => {
    const ok = '- a.\n\nFor your child, this school is a poor fit because x.';
    expect(splitClosingSentence(ok)).toBe(ok);
    expect(splitClosingSentence('- a.\n- b.')).toBe('- a.\n- b.');
  });
  test('only the LAST line is looked at: the phrase in an earlier bullet is left alone', () => {
    const s = '- Note. For your child, ask about SEN.\n- Another point.';
    expect(splitClosingSentence(s)).toBe(s);
  });
});

describe('unpipeProse: a paragraph that starts with a table pipe', () => {
  const TABLE = '| Dimension | Evidence level | Notes |\n|---|---|---|\n| Faith / values-driven | Not evident | No faith character is indicated in the evidence. |';
  const PROSE = '| A child who likes challenge, clear routines and being pushed to do well will do well here.  A child who needs a very low-pressure environment should look elsewhere.';
  test('as it was live (the page drew a vertical line): the pipe goes, double spaces collapse, and it is a paragraph after a blank line', () => {
    const out = unpipeProse(`${TABLE}\n\n${PROSE}`);
    expect(out).toBe(`${TABLE}\n\nA child who likes challenge, clear routines and being pushed to do well will do well here. A child who needs a very low-pressure environment should look elsewhere.`);
  });
  test('stuck directly under the table (no blank line) it gets one, or markdown would read it as another row', () => {
    const out = unpipeProse(`${TABLE}\n${PROSE}`);
    expect(out.split('\n').slice(-2)[0]).toBe('');
  });
  test('with an EMPTY first cell, as the C1 normaliser makes it ("| | A child ..."), the same', () => {
    expect(unpipeProse('| | A child who likes challenge and clear routines will do well in this school.')).toBe('A child who likes challenge and clear routines will do well in this school.');
    expect(unpipeProse('|  |  | A child who likes challenge and clear routines will do well in this school. |')).toBe('A child who likes challenge and clear routines will do well in this school.');
  });
  test('a trailing pipe is removed too', () => {
    expect(unpipeProse('| A child who likes challenge and clear routines will do well in this school. |')).toBe('A child who likes challenge and clear routines will do well in this school.');
  });
  test('real table rows (several cells), the separator and short one-cell rows are untouched', () => {
    expect(unpipeProse(TABLE)).toBe(TABLE);
    expect(unpipeProse('| Postcode |\n|---|\n| SE16 2TU |')).toBe('| Postcode |\n|---|\n| SE16 2TU |');
  });
});

describe('tidySections', () => {
  test('C1 and C2 get their repairs; other sections are left alone', () => {
    const secs = [
      { heading: 'C1. School Character', body: '| a | b |\n|---|---|\n| x | y |\n\n| A child who likes challenge and clear routines will do well in this school. |' },
      { heading: 'C2. Pros and Cons', body: '- a. **Reasons to think twice:**\n- b' },
      { heading: 'A4. Intake', body: '| a | b |\n- c. **Reasons to think twice:**' },
    ];
    const out = tidySections(secs);
    expect(out[0].body.split('\n').at(-1)).toBe('A child who likes challenge and clear routines will do well in this school.');
    expect(out[1].body).toBe('- a.\n\n**Reasons to think twice:**\n- b');
    expect(out[2].body).toBe('| a | b |\n- c. **Reasons to think twice:**');
  });
  test('sections with no body, no sections at all: no crash', () => {
    expect(tidySections([{ heading: 'C1. X' }, null, undefined])).toHaveLength(3);
    expect(tidySections(undefined)).toBeUndefined();
  });
});

describe('missingResearchParts: which required research sections a reply skipped', () => {
  const sec = (...ids) => ids.map(id => ({ heading: `${id}. Some title`, body: 'x' }));
  test('Branch 1 needs B1-B4 and C1-C3; B5 and C4 are optional', () => {
    expect(REQUIRED_RESEARCH.prompt_branch_1).toEqual(['B1', 'B2', 'B3', 'B4', 'C1', 'C2', 'C3']);
    expect(missingResearchParts(sec('B1', 'B2', 'B3', 'B4', 'C1', 'C2', 'C3'), 'prompt_branch_1')).toEqual([]);
    expect(missingResearchParts(sec('B2', 'B3', 'B4', 'C1', 'C2', 'C3'), 'prompt_branch_1')).toEqual(['B1']);                 // the live Eton case
    expect(missingResearchParts(sec('B1', 'B2', 'B3', 'B4', 'C1', 'C2', 'C3', 'B5', 'C4'), 'prompt_branch_1')).toEqual([]);
    expect(missingResearchParts([], 'prompt_branch_1')).toEqual(['B1', 'B2', 'B3', 'B4', 'C1', 'C2', 'C3']);
  });
  test('Branch 2 needs B1-B3 and C1-C2; A sections and repeated headings do not count', () => {
    expect(missingResearchParts(sec('B1', 'B2', 'B3', 'C1'), 'prompt_branch_2')).toEqual(['C2']);
    expect(missingResearchParts([{ heading: 'A2. Observations' }, { heading: 'A2. Observations' }], 'prompt_branch_2')).toEqual(['B1', 'B2', 'B3', 'C1', 'C2']);
  });
  test('a branch with no list, and odd input, give nothing', () => {
    expect(missingResearchParts(sec('B1'), 'prompt_branch_3')).toEqual([]);
    expect(missingResearchParts(undefined, 'prompt_branch_9')).toEqual([]);
    expect(missingResearchParts([null, { heading: undefined }], 'prompt_branch_1')).toHaveLength(7);
  });
});


describe('repairTableColumns / repairModelTables: a model table row with the wrong number of cells', () => {
  const HEAD = '| Dimension | Winner | By how much |\n|---|---|---|';
  test('a row with one cell too many has the extra joined into the last cell (nothing is lost)', () => {
    expect(repairTableColumns(`${HEAD}\n| Destinations | Reigate | Clearly | 31% vs 18% |`)).toBe(`${HEAD}\n| Destinations | Reigate | Clearly - 31% vs 18% |`);
  });
  test('an extra EMPTY cell is dropped, a short row is padded', () => {
    expect(repairTableColumns(`${HEAD}\n| Absence | Redriff | Slightly | |\n| Financial | Reigate |`)).toBe(`${HEAD}\n| Absence | Redriff | Slightly |\n| Financial | Reigate |  |`);
  });
  test('right rows, the separator, text around the table and escaped pipes are left exactly as they are', () => {
    const body = `Intro.\n\n${HEAD}\n| Inspection | Redriff | A \\| B |\n\nThe verdict paragraph.`;
    expect(repairTableColumns(body)).toBe(body);
  });
  test('something that is not a readable table (no separator row) is left alone', () => {
    const body = '| just | some | pipes | here |\n| and | more |';
    expect(repairTableColumns(body)).toBe(body);
  });
  test('each table in a section is repaired by its own header', () => {
    const body = `${HEAD}\n| A | B | C | D |\n\ntext\n\n| X | Y |\n|---|---|\n| 1 | 2 | 3 |`;
    expect(repairTableColumns(body)).toBe(`${HEAD}\n| A | B | C - D |\n\ntext\n\n| X | Y |\n|---|---|\n| 1 | 2 - 3 |`);
  });
  test('repairModelTables touches only model-written (paid) sections, and keeps every other field', () => {
    const broken = `${HEAD}\n| Destinations | Reigate | Clearly | extra |`;
    const out = repairModelTables({ status: 'completed', sections: [{ heading: 'C1. Head-to-Head Verdict', body: broken, flag: 'none' }, { heading: 'A2. Inspection Outcomes', body: broken, flag: 'none' }] });
    expect(out.status).toBe('completed');
    expect(out.sections[0].body).toContain('Clearly - extra |');
    expect(out.sections[0].flag).toBe('none');
    expect(out.sections[1].body).toBe(broken);                 // a table built by code is not bent
    expect(repairModelTables({ status: 'x' })).toEqual({ status: 'x' });
  });
});

describe('removeSearchPageLinks: a search-results page is not a source', () => {
  test('a link to a Google (or Bing, DuckDuckGo) results page is removed from a sentence, and the sentence stays', () => {
    expect(removeSearchPageLinks('No strong complaint trail was found. [Search results](https://www.google.com/search?q=Redriff+mumsnet) [Ofsted](https://reports.ofsted.gov.uk/provider/21/137648)'))
      .toBe('No strong complaint trail was found. [Ofsted](https://reports.ofsted.gov.uk/provider/21/137648)');
    expect(removeSearchPageLinks('Thin. [x](https://www.bing.com/search?q=a) [y](https://duckduckgo.com/?q=b)')).toBe('Thin.');
  });
  test('a line that was only such a link (a source-list entry) goes entirely; real sources and other lines are untouched', () => {
    const body = '[Search](https://www.google.com/search?q=a)\n- [School](https://school.example/admissions)\n- - [r](https://www.google.com/search?q=b)';
    expect(removeSearchPageLinks(body)).toBe('- [School](https://school.example/admissions)');
  });
  test('a Google Maps or Google Docs link is NOT a search page and stays; text without such links is returned as it is', () => {
    const keep = 'See [the map](https://www.google.com/maps/place/Redriff) and [the form](https://docs.google.com/forms/d/1).';
    expect(removeSearchPageLinks(keep)).toBe(keep);
    expect(removeSearchPageLinks('plain text')).toBe('plain text');
  });
});

describe('cleanModelSections: a section that found nothing is left out', () => {
  test('NO_FINDINGS (any formatting) as the whole body removes the section; a section that merely mentions it stays', () => {
    for (const body of ['NO_FINDINGS', '`NO_FINDINGS`', '**NO_FINDINGS**.', '  no_findings  ']) expect([body, NO_FINDINGS.test(body)]).toEqual([body, true]);
    const out = cleanModelSections({ status: 'completed', sections: [
      { heading: 'B4. Community Sentiment', body: 'NO_FINDINGS' }, { heading: 'B5. Destinations', body: '`NO_FINDINGS`' },
      { heading: 'B2. Admissions', body: 'Apply through the council. The NO_FINDINGS rule is not applied here.' }, { heading: 'A2. Inspection Outcomes', body: '| a | b |' } ] });
    expect(out.sections.map(s => s.heading)).toEqual(['B2. Admissions', 'A2. Inspection Outcomes']);
    expect(out.status).toBe('completed');
  });
  test('a response with no sections is returned unchanged', () => {
    expect(cleanModelSections({ status: 'x' })).toEqual({ status: 'x' });
  });
});

describe('mergeSourceSections: ONE Sources section, with areas', () => {
  const official = { heading: 'Official Sources', body: 'Government data used in the tables:\n- [GIAS](https://gias.example/1)', flag: 'none' };
  const primary = { heading: 'C4. Sources', body: '- [Ofsted](https://ofsted.example/1)', flag: 'none' };
  const secondary = { heading: 'Secondary Sources', body: '[School site](https://school.example/)', flag: 'none' };
  const other = { heading: 'C3. Best Next Moves', body: '- x', flag: 'none' };

  test('three sections become one, in the order official, cited, web pages; it keeps the model\'s number and the place of the first', () => {
    const out = mergeSourceSections([other, official, primary, secondary]);
    expect(out.map(s => s.heading)).toEqual(['C3. Best Next Moves', 'C4. Sources']);
    const body = out[1].body;
    expect(body.indexOf('**Official data**')).toBeGreaterThanOrEqual(0);
    expect(body.indexOf('**Official data**')).toBeLessThan(body.indexOf('**Cited in this report**'));
    expect(body.indexOf('**Cited in this report**')).toBeLessThan(body.indexOf('**Other web pages read during the research**'));
    for (const u of ['gias.example/1', 'ofsted.example/1', 'school.example/']) expect(body).toContain(u);          // nothing is lost
  });
  test('two sections merge too (official + web pages); a single one, or none, is left exactly as it is', () => {
    expect(mergeSourceSections([official, secondary]).map(s => s.heading)).toEqual(['Sources']);
    const one = [other, official];
    expect(mergeSourceSections(one)).toBe(one);
    expect(mergeSourceSections([other])).toEqual([other]);
    expect(mergeSourceSections(undefined)).toBeUndefined();
  });
  test('a piece that starts with its own bold heading keeps it (the area answer\'s sources already say Primary Sources)', () => {
    const area = { heading: 'C4. Sources', body: '**Primary Sources** (the data behind the tables):\n- [GIAS](https://g.example)\n\n**Secondary Sources:** none.', flag: 'none' };
    const out = mergeSourceSections([area, secondary]);
    expect(out).toHaveLength(1);
    expect(out[0].body.startsWith('**Primary Sources**')).toBe(true);
    expect(out[0].body).not.toMatch(/\*\*Cited in this report\*\*/);
  });
  test('the part label of the first labelled piece is carried over, so the page groups it as before', () => {
    const out = mergeSourceSections([{ ...official, _partLabel: 'Part C — Verdict' }, primary]);
    expect(out[0]._partLabel).toBe('Part C — Verdict');
  });
});

