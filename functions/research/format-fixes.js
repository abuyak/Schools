/**
 * format-fixes.js — repairs for the small layout slips the model makes in the text it writes. Done in code because a prompt rule alone
 * is not reliable, and kept in one place so the same slip is never fixed twice in two ways.
 *
 * The slips (all seen live): a label run onto the end of the previous line, so the page draws it indented inside a bullet; a closing
 * sentence glued to the last bullet; a prose paragraph starting with a table pipe, so the page draws a vertical line.
 */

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
