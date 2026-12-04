/**
 * place-lookup.js — turns an area NAME ("Belsize Park") into a point and then a real postcode, for Branch 3 (feature branch.3.place_lookup).
 *
 * Branch 3 measures everything (schools, stations, crime, census) from one postcode. The page asks for "Postcode or area", but until now an
 * area name with no postcode skipped ALL the official data and the model wrote the whole answer from memory. Now:
 *   1. the postcode, or the outward code ("SE16"), in the question is used as before (index.js);
 *   2. otherwise the place is looked up: first postcodes.io /places (Ordnance Survey place names), then OpenStreetMap Nominatim (which
 *      knows neighbourhoods such as Belsize Park that the first list lacks);
 *   3. the postcode nearest that point is used, and the page says so ("measured from ... the postcode nearest the middle of BELSIZE PARK").
 * A place nobody can find returns null: the answer then asks for a postcode, with no model call.
 */

const POSTCODES = 'https://api.postcodes.io';
const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const UA = { 'User-Agent': 'SchoolScanner/1.0 (UK school choice app)' };      // Nominatim's policy asks automated clients to identify themselves

/** The place the parent means: "What are the schools like near Belsize Park?" -> "Belsize Park". The "What matters to me" tail is not part of it. */
export function placePhrase(question) {
  const q = String(question ?? '').replace(/\s*What matters to me:[\s\S]*$/i, '').trim();
  const m = /\b(?:near|around|in|at|for|by|close to)\s+(.+?)\s*[?.!]*$/i.exec(q);
  const phrase = (m ? m[1] : q).replace(/^(?:the\s+)?(?:area\s+of\s+)?/i, '').replace(/\s+/g, ' ').trim();
  return phrase.length >= 2 && phrase.length <= 80 ? phrase : '';
}

/** The postcode nearest a point (the same lookup the outward-code path uses), or null. */
export async function nearestPostcode(lat, lon, fetchJson) {
  if (lat == null || lon == null) return null;
  const j = await fetchJson(`${POSTCODES}/postcodes?lon=${lon}&lat=${lat}&limit=1&radius=2000`);
  return j?.result?.[0]?.postcode ?? null;
}

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };

/**
 * @param {string} phrase
 * @param {(url:string, headers?:object)=>Promise<object|null>} fetchJson
 * @returns {Promise<{lat:number, lon:number, name:string, source:'postcodes.io'|'openstreetmap'}|null>}
 */
export async function resolvePlace(phrase, fetchJson) {
  if (!phrase) return null;
  const q = encodeURIComponent(phrase);
  const os = await fetchJson(`${POSTCODES}/places?q=${q}&limit=1`);
  const p = os?.result?.[0];
  if (p && num(p.latitude) != null && num(p.longitude) != null) return { lat: num(p.latitude), lon: num(p.longitude), name: phrase, source: 'postcodes.io' };

  const osm = await fetchJson(`${NOMINATIM}?format=jsonv2&countrycodes=gb&limit=1&q=${q}`, UA);
  const r = Array.isArray(osm) ? osm[0] : null;
  if (r && num(r.lat) != null && num(r.lon) != null) return { lat: num(r.lat), lon: num(r.lon), name: phrase, source: 'openstreetmap' };
  return null;
}

/** Words for a place we could not find: no model is asked, nothing is invented. */
export const NEEDS_POSTCODE = {
  title: 'I could not find that place',
  summary: 'I could not match that to a place in the UK, and I will not guess where you mean. Please give a postcode instead (for example NW3 4JH), or check the spelling of the area. Everything on this page is measured from a postcode, so a postcode gives the most exact answer.',
};
