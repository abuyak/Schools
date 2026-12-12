/**
 * UNIT: every heading the PROMPTS ask the model to write is classified (paid, or deliberately free) with the name the model really uses.
 * Why: the real full reports (2026-12-12) showed "What It's Like to Be a Pupil", "Extracurricular" and "School Character: Who Thrives Here ..." treated as
 * free because section-titles.js listed other names. The scripted test model used the old names, so nothing failed. This test reads the prompt files.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { isPaidSection, sectionTitle, FREE_MODEL_TITLES } from '../../section-titles.js';

const MD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.md');
const FILES = ['prompt_branch_1_bc_v1.md', 'prompt_branch_2_compare_schools_v2.md', 'prompt_branch_3_postcode_or_area.md'];

/** headings like `### **B2. Admissions**`, `### B2. Admissions`, and `Heading: `## B2. Admissions`` (the exact string the model is told to write) */
function headingsIn(file) {
  const text = fs.readFileSync(path.join(MD, file), 'utf8');
  const out = new Set();
  for (const m of text.matchAll(/^#{2,4}\s+\**([ABC]\d+\.\s+[^*\n]+?)\**\s*$/gm)) out.add(m[1].trim());
  for (const m of text.matchAll(/Heading:\s*`##\s+([ABC]\d+\.\s+[^`\n]+)`/g)) out.add(m[1].trim());
  return [...out];
}

describe('the section names in the prompts are classified', () => {
  test.each(FILES)('%s: every B and C section is paid, or deliberately free; every A "Observations" section is paid', (file) => {
    const found = headingsIn(file);
    expect(found.length).toBeGreaterThan(4);                                   // the extraction works
    const unclassified = [];
    for (const h of found) {
      const title = sectionTitle(h);
      if (/^A\d/.test(h) && !/Observations/i.test(h)) continue;                // the tables built by code are free and are not model-written
      if (!isPaidSection(h) && !FREE_MODEL_TITLES.has(title)) unclassified.push(h);
    }
    expect(unclassified).toEqual([]);
  });

  test('the three names that were wrong are paid', () => {
    for (const h of ["B1. What It's Like to Be a Pupil", 'B3. Extracurricular', 'C1. School Character — Who Thrives Here (and Who Should Look Elsewhere)']) expect([h, isPaidSection(h)]).toEqual([h, true]);
  });
});
