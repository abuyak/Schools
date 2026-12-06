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
  const obs = /^A(\d+)\.\s*Observations?$/i.exec(h);
  if (obs) return PART_A_NAMES[`A${obs[1]}`] ? `${PART_A_NAMES[`A${obs[1]}`]} - Observations` : 'Observations';
  return h.replace(/^(?:[ABC]\d+(?:\.\d+)*|\d+)\.\s*/, '') || h;
}

/** A response body with a `title` added to every section (the `heading` is left exactly as it was). */
export function withTitles(body) {
  if (!Array.isArray(body?.sections)) return body;
  return { ...body, sections: body.sections.map(s => (s && typeof s.heading === 'string' ? { ...s, title: sectionTitle(s.heading) } : s)) };
}
