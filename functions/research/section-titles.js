/**
 * The names the reader sees for sections. The server keeps its internal ids ("A2. Inspection Outcomes", "B1. ...", "C1. ...") because the pipeline
 * that merges, orders and checks the sections is keyed on them; the reader gets a plain `title` beside each `heading` (no letter, no number), and an
 * observations section is named after the section it comments on ("Inspection Outcomes - Observations"). No imports: usable (and testable) alone.
 */

/** Part A section names: the single source of truth for them (govuk.js builds its "A2. Inspection Outcomes" headings from this). */
export const PART_A_NAMES = {
  A1: 'School Identity',
  A2: 'Inspection Outcomes',
  A3: 'Academic Performance',
  A4: 'Intake & Cohort',
  A5: 'Absence & Engagement',
  A6: 'Financial Health',
  A7: 'Area Context',
  improvement: 'What the School Needs to Improve',  // unnumbered, between A2 and A3
};

/** "A2. Observations" -> "Inspection Outcomes - Observations"; "B1. Pupil Experience" -> "Pupil Experience"; "A3.1. Attainment 8" -> "Attainment 8"; "2. Backup Routes" -> "Backup Routes". */
export function sectionTitle(heading) {
  const h = String(heading ?? '').trim();
  // "A3. KS2 Observations" (one per Key Stage, feedback ticket 2027-01-02) -> "Academic Performance (KS2) - Observations"
  const obs = /^A(\d+)\.\s*(?:(KS[245])\s+)?Observations?$/i.exec(h);
  if (obs) return PART_A_NAMES[`A${obs[1]}`] ? `${PART_A_NAMES[`A${obs[1]}`]}${obs[2] ? ` (${obs[2].toUpperCase()})` : ''} - Observations` : 'Observations';
  return h.replace(/^(?:[ABC]\d+(?:\.\d+)*|\d+)\.\s*/, '') || h;
}

/**
 * Which sections will sit BEHIND THE PAYWALL: the ones the main model writes from the data (the "Observations" on each Part A section, the research
 * sections, the verdicts and next steps), not the header, the tables built by code, or the lists of sources. A FIRST DECISION, in one place: change it
 * here and everything that reads `paid` follows. Named by the plain title the reader sees, so one list serves every branch.
 */
export const PAID_TITLES = new Set([
  // single school and comparison: research and verdict sections
  'Pupil Experience', 'Admissions', 'Extracurricular & Clubs', 'Community Sentiment', 'Destinations', 'School Character', 'Pros and Cons', 'Next Steps',
  // the names the prompts really use (a test, unit/section-headings-vs-prompts, reads the prompt files so the two cannot drift again)
  "What It's Like to Be a Pupil", 'Extracurricular',
  'What Parents Say', 'Where Pupils Go Next', 'Head-to-Head Verdict', 'Which Child Thrives Where', 'Tradeoffs', 'Best Next Move',
  // area: the model's reading of the figures
  'Area Strengths & Weaknesses', 'Area Assessment', 'Tradeoffs & Risks', 'Best Next Moves',
]);
/** Written by the model but FREE (the first thing a parent reads, or a list): a test makes every model-written section one or the other, so a new one forces a decision. */
export const FREE_MODEL_TITLES = new Set(['Direct Answer', 'Quick Comparison Grid', 'Area Scorecard', 'Sources', 'Primary Sources', 'Secondary Sources', 'Official Sources']);

/** True for a section that will sit behind the paywall (by its heading). */
export function isPaidSection(heading) {
  const t = sectionTitle(heading);
  // "School Character — Who Thrives Here (and Who Should Look Elsewhere)": the model's own subtitle follows the name
  return /(^|\s-\s)Observations$/.test(t) || PAID_TITLES.has(t) || /^School Character\b/.test(t);
}

/** A response body with a `title` added to every section (the `heading` is left exactly as it was), and `paid: true` on the sections that will sit behind the paywall (isPaidSection). */
export function withTitles(body) {
  if (!Array.isArray(body?.sections)) return body;
  return { ...body, sections: body.sections.map(s => (s && typeof s.heading === 'string' ? { ...s, title: sectionTitle(s.heading), ...(isPaidSection(s.heading) ? { paid: true } : {}) } : s)) };
}
