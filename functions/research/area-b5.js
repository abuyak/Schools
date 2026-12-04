/**
 * area-b5.js — Branch 3's "B5. Area Assessment" (feature branch.3.area_assessment): the model's critical reading of Part B.
 *
 * B1-B4 (area profile, crime, housing, connectivity) are tables the server renders from official data. B5 is the one Part B section the
 * model writes: what those figures do and do not say about living there. It is handed the SAME text the parent sees in B1-B4 (so it cannot
 * quote a number the page does not show) plus the IMD decile in words, and the section opens with a fixed line saying it is an AI reading.
 */
import { imdPlain } from './govuk.js';

export const B5_HEADING = 'B5. Area Assessment';
export const B5_INTRO = '_A critical reading of B1 to B4 above, written by AI from those figures only. Check the figures themselves; the notes under each table say what they cover._';

const MAX_PER_SECTION = 3500;

/**
 * The facts the model may use for B5: the rendered B1-B4 text, verbatim, with scope notes kept. Nothing else is added except the IMD
 * decile in words (the number alone has been misread as "most deprived").
 * @param {{heading:string, body:string}[]} sections  the server-rendered Part B sections
 * @param {object|null} area  getAreaData result (for the IMD decile)
 */
export function areaAssessmentModelBlock(sections, area) {
  const parts = (sections ?? []).filter(s => /^B[1-4]\./.test(s?.heading ?? '') && s.body);
  if (!parts.length) return '';
  const imd = area?.imd?.imdDecile;
  const lines = [
    '\n\n---',
    '## Area facts shown in Part B (B1-B4), for your B5 assessment',
    'These are exactly the figures the parent can already see. Use ONLY these. Every number in B5 must be copied from here; if a dimension has no figures here, say "not available".',
  ];
  if (imd != null) lines.push(`Deprivation (IMD, the postcode's own small area): decile ${imd}/10, 10 = LEAST deprived: ${imdPlain(imd)}.`);
  for (const s of parts) lines.push('', `### ${s.heading}`, String(s.body).slice(0, MAX_PER_SECTION));
  lines.push('---\n');
  return lines.join('\n');
}

/**
 * Takes the model's B5 out of its sections (it writes it among the A sections) so the server can place it after B4.
 * @returns {{b5: object|null, rest: object[]}}  b5 has the fixed intro line in front of the model's text
 */
export function takeB5(sections) {
  const all = Array.isArray(sections) ? sections : [];
  const found = all.find(s => /^B5\./i.test(String(s?.heading ?? '')));
  const rest = all.filter(s => s !== found && !/^B5\./i.test(String(s?.heading ?? '')));
  const text = String(found?.body ?? '').trim();
  if (!found || text.length < 40) return { b5: null, rest };
  return { b5: { heading: B5_HEADING, body: `${B5_INTRO}\n\n${text}`, flag: 'none' }, rest };
}

// ── A check on what the model wrote (logged, never used to change the page) ─────────────────────────────────────────────────────────
const NUMBER = /\d[\d,]*(?:\.\d+)?/g;
const norm = (n) => n.replace(/,/g, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
/** Numbers of two or more digits (or with a decimal), commas and trailing zeros removed. Single digits are words like "3-month" and "1 of 4". */
export function numbersIn(text) {
  const out = new Set();
  for (const raw of String(text ?? '').match(NUMBER) ?? []) { const n = norm(raw); if (n.replace('.', '').length >= 2) out.add(n); }
  return out;
}
/** Words that sound like a market claim no figure supports; only checked in the "Bottom line" bullet (the other bullets may say "not safe to conclude"). */
export const BOTTOM_LINE_BANNED = /\b(demand|popular(?:ity)?|sought[- ]after|desirable|vibrant|thriving|up-and-coming|booming)\b/gi;
/**
 * @param {string} b5Text  the model's B5 body (the fixed AI-reading line is ignored)
 * @param {string} factsText  what the model was given (areaAssessmentModelBlock)
 * @returns {{numbers:number, ungrounded:string[], bannedInBottomLine:string[]}}
 */
export function b5Check(b5Text, factsText) {
  const text = String(b5Text ?? '').replace(B5_INTRO, '');
  const facts = numbersIn(factsText);
  const mine = [...numbersIn(text)];
  const bottom = /^[-*]\s*\*\*Bottom line:?\*\*:?\s*(.*)$/im.exec(text)?.[1] ?? '';
  return {
    numbers: mine.length,
    ungrounded: mine.filter(n => !facts.has(n)),
    bannedInBottomLine: [...new Set((bottom.match(BOTTOM_LINE_BANNED) ?? []).map(w => w.toLowerCase()))],
  };
}

