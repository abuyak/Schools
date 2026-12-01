/**
 * Reads the wiremock specs in docs/mocks/ so tests can enforce them instead of restating them.
 * The Branch 2 v2 and Branch 3 v1 specs each have a "## Section order" code block whose lines look like
 *     A2. Observations                  ← AI bullets
 *     A3.1 through A3.17                ← server tables (varies by phase)
 * which gives us, per section: its id, whether the SERVER renders it deterministically or the AI writes it,
 * and its position in the page.
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const MOCKS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'docs', 'mocks');

/** @returns {{id:string, title:string, owner:'server'|'ai'}[]} in page order */
export function loadSectionOrder(file) {
  const md = readFileSync(join(MOCKS, file), 'utf8');
  const start = md.indexOf('## Section order');
  if (start < 0) throw new Error(`${file}: no "## Section order" block`);
  const block = md.slice(start).match(/```\n([\s\S]*?)```/)?.[1];
  if (!block) throw new Error(`${file}: "## Section order" has no code block`);

  const out = [];
  for (const raw of block.split('\n')) {
    if (!raw.trim()) continue;
    const [left, right = ''] = raw.split('←');
    const owner = /server/i.test(right) ? 'server' : 'ai';
    const L = left.trim();
    if (/^A3\.1 through A3\.17$/.test(L)) { for (let i = 1; i <= 17; i++) out.push({ id: `A3.${i}`, title: '', owner }); continue; }
    if (/^What the School Needs to Improve/.test(L)) { out.push({ id: 'NEEDS', title: L, owner }); continue; }
    const m = L.match(/^([ABC]\d+(?:\.\d+)?)\.?\s*(.*)$/);
    if (!m) throw new Error(`${file}: cannot parse spec line "${raw.trim()}"`);
    out.push({ id: /^Observations/.test(m[2]) ? `${m[1]}.obs` : m[1], title: m[2], owner });
  }
  return out;
}

/** Maps a rendered heading ("A3.1. Attainment 8", "A2. Observations", "B3. Housing") to a spec id. */
export function headingId(heading) {
  const h = String(heading ?? '').trim();
  if (/^What the School Needs to Improve/i.test(h)) return 'NEEDS';
  const m = h.match(/^([ABC]\d+(?:\.\d+)?)\.?\s+(.*)$/);
  if (!m) return null;
  return /^Observations/i.test(m[2]) ? `${m[1]}.obs` : m[1];
}

/**
 * Checks rendered sections against a spec.
 * @param {{heading:string}[]} sections  what the renderer produced
 * @param {{id:string, owner:string}[]} spec
 * @param {{alias?:Record<string,string>|((id:string)=>string|undefined), expectOwner?:'server'|'ai'}} opts  alias: rendered id → spec id
 */
export function checkAgainstSpec(sections, spec, { alias = {}, expectOwner } = {}) {
  const pos = new Map(spec.map((s, i) => [s.id, i]));
  const owner = new Map(spec.map(s => [s.id, s.owner]));
  const unknown = [], wrongOwner = [], outOfOrder = [];
  let last = -1, lastId = '';
  for (const sec of sections) {
    const raw = headingId(sec.heading);
    const id = raw ? ((typeof alias === 'function' ? alias(raw) : alias[raw]) ?? raw) : null;
    if (!id || !pos.has(id)) { unknown.push(sec.heading); continue; }
    if (expectOwner && owner.get(id) !== expectOwner) wrongOwner.push(`${sec.heading} (spec says ${owner.get(id)})`);
    if (pos.get(id) < last) outOfOrder.push(`${sec.heading} comes after ${lastId}`);
    else { last = pos.get(id); lastId = id; }
  }
  return { unknown, wrongOwner, outOfOrder };
}
