/**
 * area-origin.js — one plain sentence saying WHERE every distance on a Branch 3 page is measured from.
 *
 * Schools, stations and crime are all measured from one point: the centre of a postcode. If the reader gave only an area
 * ("SE16"), the code picks the real postcode nearest the middle of it; the page must say so, because a different street in
 * the same district gives different walks and different crime counts.
 */
const squash = (s) => String(s ?? '').toUpperCase().replace(/\s+/g, '');

/**
 * How section intros name the starting point: the postcode alone when the reader gave it, but "SE16 2TU (approximate centre of SE16)"
 * when we picked it for them, so a reader who typed only an area is not left thinking SE16 2TU is somewhere they chose.
 */
export function placeLabel({ asked, used } = {}) {
  const u = String(used ?? '').toUpperCase().replace(/\s+/g, ' ').trim();
  const a = String(asked ?? '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (!u) return '';
  return !a || squash(a) === squash(u) ? u : `${u} (approximate centre of ${a})`;
}

/** @param {{asked?:string, used?:string}} p  asked = what the reader typed; used = the full postcode we measured from */
export function originNote({ asked, used } = {}) {
  const u = String(used ?? '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (!u) return '';
  const a = String(asked ?? '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (!a || squash(a) === squash(u)) return `Everything on this page is measured from the centre of ${u}, the postcode you gave.`;
  return `Everything on this page is measured from the centre of ${u}, the postcode nearest the middle of ${a} (you gave an area, not a street). Another street in ${a} will give different distances: ask with a full postcode for a particular address.`;
}
