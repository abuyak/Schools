/**
 * The title of a Branch 1 answer is written by the model ("Fortismere School (Haringey)"). The local authority in the brackets is a
 * fact we hold, so a wrong one is put right from the register: a live answer for Fortismere (Haringey) once read "(Merton)".
 * Only a bracket that names ANOTHER local authority is replaced; any other bracket ("(Academy)") is left alone.
 */
import { giasSchools } from './local-data.js';

let _authorities = null;
const authorities = () => _authorities ??= new Set(giasSchools().map(s => String(s['LA (name)'] ?? '').trim().toLowerCase()).filter(Boolean));

/**
 * @param {string} title  the model's title
 * @param {string|null|undefined} la  the school's local authority from the register
 * @param {Set<string>} [known]  lower-case local authority names (default: every one in the bundled register)
 * @returns {string} the title, with a wrong local authority in the final brackets replaced by la
 */
export function titleWithOwnAuthority(title, la, known = authorities()) {
  const t = String(title ?? '');
  const own = String(la ?? '').trim();
  if (!t || !own) return t;
  const m = /\(([^()]+)\)\s*$/.exec(t);
  if (!m) return t;
  const named = m[1].trim().toLowerCase();
  if (named === own.toLowerCase() || !known.has(named)) return t;
  return `${t.slice(0, m.index)}(${own})${t.slice(m.index + m[0].length)}`;
}
