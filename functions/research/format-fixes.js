/**
 * format-fixes.js — repairs for the small layout slips the model makes in the text it writes. Done in code because a prompt rule alone
 * is not reliable, and kept in one place so the same slip is never fixed twice in two ways.
 *
 * The slips (all seen live): a label run onto the end of the previous line, so the page draws it indented inside a bullet; a closing
 * sentence glued to the last bullet; a prose paragraph starting with a table pipe, so the page draws a vertical line.
 */

import { isPaidSection, sectionTitle } from './section-titles.js';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * "…the last bullet. **Reasons to think twice:**\n- next" -> the label starts its own paragraph.
 * Only a label that ENDS its line is moved (a word inside a sentence is left alone).
 * @param {string} body
 * @param {string[]} labels  e.g. ['Weaknesses', 'Reasons to think twice']  (no colon, no asterisks)
 */
export function splitRunOnLabels(body, labels) {
  let out = String(body ?? '');
  for (const label of labels) {
    const re = new RegExp(`([^\\n])[ \\t]+((?:\\*\\*)?${escapeRe(label)}:?(?:\\*\\*)?:?)(?=[ \\t]*(?:\\n|$))`, 'gi');
    out = out.replace(re, (m, before, heading) => `${before}\n\n${heading}`);
  }
  return out;
}

/** C2's closing "For your child, this school is a … fit because …" glued onto the last bullet: it is a paragraph of its own. */
export function splitClosingSentence(body) {
  const lines = String(body ?? '').split('\n');
  let i = lines.length - 1;
  while (i >= 0 && !lines[i].trim()) i--;
  if (i < 0 || !/^\s*[-*]\s/.test(lines[i])) return String(body ?? '');
  const m = /^(.*?[.!?])\s+(For your child,\s.*)$/i.exec(lines[i]);
  if (!m) return String(body ?? '');
  lines.splice(i, 1, m[1], '', m[2]);
  return lines.join('\n');
}

/**
 * A paragraph the model started with a table pipe ("| A child who likes challenge ... ", or "| | A child ..." once normalised) has no other cells: it is prose, so the pipe goes
 * and it becomes a paragraph (with a blank line before it, or it would be read as one more table row).
 * Needs at least 40 characters and a few words, so a real one-cell table row is not touched.
 */
export function unpipeProse(body) {
  const lines = String(body ?? '').split('\n');
  const out = [];
  for (const line of lines) {
    const m = /^\s*(?:\|\s*)+([^|]*?)\s*\|?\s*$/.exec(line);          // any number of EMPTY leading cells, then ONE text cell (the C1 normaliser adds an empty one)
    const text = m ? m[1].trim() : '';
    if (m && text.length >= 40 && text.split(/\s+/).length >= 6 && !/^[-:\s]+$/.test(text)) {
      if (out.length && out[out.length - 1].trim() !== '') out.push('');
      out.push(text.replace(/\s{2,}/g, ' '));
    } else out.push(line);
  }
  return out.join('\n');
}

/** The cells of a markdown table row, split on pipes that are not escaped (`\|`). */
const tableCells = (line) => line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map(c => c.trim());
const isTableRow = (line) => line.trim().startsWith('|');
const isSeparatorRow = (line) => /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(line.trim());

/**
 * Every row of a markdown table has as many cells as the table's header (the separator row says how many). The model sometimes writes a row
 * with one cell too many ("| Destinations | Reigate | Slightly | and a note |"), which the page draws as a broken row: here the extra cells are
 * joined into the last cell (nothing is lost), and a short row is padded. Only tables the model wrote (the paid sections) are touched: the
 * tables built by code are already right, and a code table with a deliberately different shape must not be bent.
 * @param {string} body
 * @returns {string}
 */
export function repairTableColumns(body) {
  const lines = String(body ?? '').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    if (!isTableRow(lines[i])) { out.push(lines[i]); i++; continue; }
    let j = i;
    while (j < lines.length && isTableRow(lines[j])) j++;
    const block = lines.slice(i, j);
    const sep = block.find(isSeparatorRow);
    const n = sep ? tableCells(sep).length : 0;
    if (n < 2) { out.push(...block); i = j; continue; }              // not a table we can read: leave it as written
    for (const line of block) {
      if (isSeparatorRow(line)) { out.push(line); continue; }
      const cells = tableCells(line);
      if (cells.length === n) { out.push(line); continue; }
      let fixed;
      if (cells.length > n) {
        const extra = cells.slice(n - 1).filter(Boolean).join(' - ');
        fixed = [...cells.slice(0, n - 1), extra];
      } else fixed = [...cells, ...Array(n - cells.length).fill('')];
      out.push(`| ${fixed.join(' | ')} |`);
    }
    i = j;
  }
  return out.join('\n');
}

/** A response body whose model-written (paid) sections have their table rows repaired (repairTableColumns). Other sections and fields are untouched. */
export function repairModelTables(body) {
  if (!Array.isArray(body?.sections)) return body;
  return { ...body, sections: body.sections.map(s => (s && typeof s.body === 'string' && isPaidSection(s.heading ?? '') ? { ...s, body: repairTableColumns(s.body) } : s)) };
}

/** A markdown link to a search engine's results page: not a source (the model has cited google.com/search?q=... as if it were one). */
const SEARCH_PAGE_LINK = /\s*\[[^\]]*\]\(\s*https?:\/\/(?:www\.)?(?:google|bing|duckduckgo|yahoo|ecosia|brave|search\.brave)\.[a-z.]+\/(?:search|html|\?q=|\?)[^)]*\)/gi;

/** A body without links to search-results pages. A line that was only such a link (a source list entry) goes entirely. */
export function removeSearchPageLinks(body) {
  const text = String(body ?? '');
  if (!/(google|bing|duckduckgo|yahoo|ecosia|brave)\./i.test(text)) return text;
  return text.split('\n').map(line => {
    const cleaned = line.replace(SEARCH_PAGE_LINK, '');
    if (cleaned !== line && !/[A-Za-z0-9]/.test(cleaned.replace(/^[\s>*\-\d.)]+/, ''))) return null;        // nothing but the link (and a bullet) was on the line
    return cleaned !== line ? cleaned.replace(/\s+([.,;])/g, '$1').replace(/\s+$/, '') : line;
  }).filter(l => l !== null).join('\n');
}

/** The one-line "found nothing" a research section may write (the prompts say so): the section is then left out of the report. */
export const NO_FINDINGS = /^[\s*_`>-]*NO_FINDINGS[\s*_`.!-]*$/i;

/**
 * The response after the model's text is cleaned: search-page links removed from every section, and sections whose whole body is NO_FINDINGS left out
 * (a section that found nothing is not sold as content). Other fields are untouched.
 */
export function cleanModelSections(body) {
  if (!Array.isArray(body?.sections)) return body;
  const sections = [];
  for (const s of body.sections) {
    if (s && typeof s.body === 'string') {
      if (NO_FINDINGS.test(s.body)) continue;
      const cleaned = removeSearchPageLinks(s.body);
      sections.push(cleaned === s.body ? s : { ...s, body: cleaned });
    } else sections.push(s);
  }
  return { ...body, sections };
}

const isOfficial = (h) => /^Official Sources$/i.test(sectionTitle(h));
const isPrimary = (h) => /^(?:Primary )?Sources?$/i.test(sectionTitle(h));
const isSecondary = (h) => /^Secondary Sources$/i.test(sectionTitle(h));

/**
 * ONE "Sources" section instead of up to three (feedback ticket 2027-01-02: "There are 3 sources sections ... Looks ugly. We need to have 1, maybe
 * broken down into separate areas"): the government data the server listed ("Official Sources"), the list the report cites ("Sources"/"Primary
 * Sources") and the web pages the research read ("Secondary Sources") become one section with those three areas, in that order, at the place of the
 * first. With fewer than two such sections nothing changes. A piece that already starts with its own bold heading keeps it.
 * @param {object[]} sections
 */
export function mergeSourceSections(sections) {
  if (!Array.isArray(sections)) return sections;
  const pieces = sections.filter(s => s && typeof s.heading === 'string' && (isOfficial(s.heading) || isPrimary(s.heading) || isSecondary(s.heading)));
  if (pieces.length < 2) return sections;
  const official = pieces.filter(p => isOfficial(p.heading)), primary = pieces.filter(p => isPrimary(p.heading)), secondary = pieces.filter(p => isSecondary(p.heading));
  const area = (group, title) => group.map(g => String(g.body ?? '').trim()).filter(Boolean).map(b => (/^\*\*[^*]+\*\*/.test(b) ? b : `**${title}**\n${b}`)).join('\n\n');
  const body = [area(official, 'Official data'), area(primary, 'Cited in this report'), area(secondary, 'Other web pages read during the research')].filter(Boolean).join('\n\n');
  const first = pieces[0];
  const numbered = /^(C\d+\.\s*)?/.exec((primary[0] ?? first).heading)?.[1] ?? '';          // "C4. " when the model's own list was numbered
  const merged = { ...first, heading: `${numbered}Sources`, body, flag: 'none' };
  const label = pieces.map(p => p._partLabel).find(Boolean);
  if (label) merged._partLabel = label;
  let placed = false;
  const out = [];
  for (const s of sections) {
    if (pieces.includes(s)) { if (!placed) { out.push(merged); placed = true; } continue; }
    out.push(s);
  }
  return out;
}

/** Applies the repairs that belong to each section of a Branch 1 or 2 answer. Mutates and returns `sections`. */
export function tidySections(sections) {
  for (const s of sections ?? []) {
    if (typeof s?.body !== 'string') continue;
    if (/^C1\./i.test(s.heading ?? '')) s.body = unpipeProse(s.body);
    if (/^C2\./i.test(s.heading ?? '')) s.body = splitClosingSentence(splitRunOnLabels(s.body, ['Reasons to choose this school', 'Reasons to think twice']));
  }
  return sections;
}

/**
 * Did the research call return ANY Part B or Part C section? A live run once returned that content under repeated "A2. Observations" /
 * "A4. Observations" headings, so Parts B and C vanished while the status said "completed". Only "none at all" counts as missing: a run
 * that legitimately has just some of them is left alone.
 */
export function hasResearchParts(sections) {
  return (sections ?? []).some(s => /^[BC]\d/.test(String(s?.heading ?? '')));
}

/**
 * The research sections each branch's prompt asks for as its core. Missing ALL of them was already caught (hasResearchParts); a reply that
 * skips ONE (B1 was left out in one of four live Eton runs) passed silently. B5/C4 (destinations, sources) are not required: they can be
 * legitimately thin or are rebuilt by the server.
 */
export const REQUIRED_RESEARCH = {
  prompt_branch_1: ['B1', 'B2', 'B3', 'B4', 'C1', 'C2', 'C3'],
  prompt_branch_2: ['B1', 'B2', 'B3', 'C1', 'C2'],
};
/** The required section ids (like "B1") this reply does not contain, in order. Empty for a branch with no list. */
export function missingResearchParts(sections, branch) {
  const have = new Set((sections ?? []).map(s => /^([BC]\d+)\./.exec(String(s?.heading ?? ''))?.[1]).filter(Boolean));
  return (REQUIRED_RESEARCH[branch] ?? []).filter(id => !have.has(id));
}
