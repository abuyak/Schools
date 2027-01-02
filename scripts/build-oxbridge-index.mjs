/**
 * Builds functions/research/sources/oxbridge-by-school.json from web/evidence-data.js (the per-school Oxford and Cambridge admissions figures the
 * project holds: Oxford cumulative 2006-2023, Cambridge 2020-2024, counts under 3 kept as lower/upper bounds, as the universities publish them).
 * Only schools with a UK postcode and at least one application are kept (the file has 8,760 records, most of them overseas).
 * Run: node scripts/build-oxbridge-index.mjs    (after replacing web/evidence-data.js with a newer export; refresh yearly, ~February)
 * Public sources behind the data (interactive dashboards, no download API): Oxford https://www.ox.ac.uk/adstats ; Cambridge
 * https://www.undergraduate.study.cam.ac.uk/apply/before/application-statistics . DfE stopped publishing Oxbridge destinations per school.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const text = fs.readFileSync(path.join(ROOT, 'web', 'evidence-data.js'), 'utf8').replace(/^\uFEFF/, '');
const data = JSON.parse(text.slice(text.indexOf('=') + 1).trim().replace(/;$/, ''));

const pc = (p) => String(p ?? '').replace(/\s+/g, '').toUpperCase();
const UK_PC = /^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/;
const range = (o) => [o?.lower ?? 0, o?.upper ?? 0];
const side = (s) => {
  const years = s?.years ?? [];
  return { a: range(s?.applications), o: range(s?.offers), c: range(s?.accepts), y: years.length ? [Math.min(...years), Math.max(...years), years.length] : null };
};

const out = [];
for (const s of data.schools) {
  const p = pc(s.postcode);
  if (!UK_PC.test(p)) continue;
  const ox = side(s.oxford), cam = side(s.cambridge);
  if (!ox.a[1] && !cam.a[1] && !ox.o[1] && !cam.o[1]) continue;
  out.push({ n: s.displayName, p, s: s.sector, ox, cam });
}
out.sort((a, b) => a.p.localeCompare(b.p) || a.n.localeCompare(b.n));
const file = path.join(ROOT, 'functions', 'research', 'sources', 'oxbridge-by-school.json');
fs.writeFileSync(file, JSON.stringify({ generatedAt: data.sourceMeta?.generatedAt ?? null, note: 'Cumulative per school; [lower, upper] bounds where the universities suppress counts under 3; y = [first year, last year, years with data].', schools: out }));
console.log(`wrote ${out.length} schools (${(fs.statSync(file).size / 1024).toFixed(0)} KB) to ${path.relative(ROOT, file)}`);
