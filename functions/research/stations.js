/**
 * stations.js — Branch 3 "B4. Connectivity": the nearest rail, Tube, DLR and tram stations, by real walking time.
 *
 * Stations come from a bundled register (sources/stations-uk.json, built from NaPTAN by scripts/build-stations-index.mjs): no request-time
 * cost, nationwide. Walking time reuses the OpenStreetMap router already used for schools (area-schools.js fetchWalking): one request.
 *
 * WHAT THIS IS NOT, and the page says so: stations only. No timetables, no service frequency, no list of which lines call, no journey times
 * to anywhere. Those need a paid or London-only service; they come with the commute feature.
 */

import { readFileSync } from 'fs';
import { haversineMiles } from './local-data.js';
import { fetchWalkingBatch, isDetour } from './area-schools.js';

export const STATION_RADIUS_MILES = 2;
const CANDIDATES = 14;        // nearest by straight line sent to the router
const SHOWN = 8;

let _stations = null;
export function loadStations() {
  if (!_stations) _stations = JSON.parse(readFileSync(new URL('./sources/stations-uk.json', import.meta.url), 'utf8')).stations;
  return _stations;
}

// The register says rail station / metro stop / tram stop and nothing about which lines call (a station can also have Tube or DLR services it lists separately, or not at all).
export const MODE_LABEL = { rail: 'Rail station', metro: 'Underground, DLR or metro stop', tram: 'Tram stop' };

/** Nearest stations by straight line (up to `limit`, within `radiusMiles`). */
export function findStationsNear(lat, lon, { radiusMiles = STATION_RADIUS_MILES, limit = CANDIDATES, stations = loadStations() } = {}) {
  return stations
    .map((s, i) => ({ id: `st${i}`, name: s.n, mode: s.m, lat: s.la, lon: s.lo, straightMi: Number(haversineMiles(lat, lon, s.la, s.lo).toFixed(2)) }))
    .filter(s => s.straightMi <= radiusMiles)
    .sort((a, b) => a.straightMi - b.straightMi)
    .slice(0, limit);
}

/** The stations to route to, shaped like the schools (id as urn): the caller adds these to the search's ONE router request. */
export function stationDestinations(origin, { stations = loadStations() } = {}) {
  return findStationsNear(origin.lat, origin.lon, { stations }).map(s => ({ urn: s.id, lat: s.lat, lon: s.lon }));
}

/**
 * @param {{map:Map|null, reason?:string}} [walking]  the result of the search's one router request (area-schools.js fetchWalkingBatch);
 *        fetched here, as a request of its own, only if not given
 * @returns {Promise<{rows:object[], walkingAvailable:boolean}>} rows sorted by walking time (straight line if the router is down)
 */
export async function buildStationRows({ origin, fetchFn, log = () => {}, stations = loadStations(), walking: given }) {
  const near = findStationsNear(origin.lat, origin.lon, { stations });
  if (!near.length) return { rows: [], walkingAvailable: true };
  const { map: walking, reason } = given ?? await fetchWalkingBatch(origin, stationDestinations(origin, { stations }), { fetchFn });
  log('stations_walking', { requested: near.length, ok: walking ? near.filter(s => walking.has(s.id)).length : 0, available: !!walking, ...(walking ? {} : { reason }) });
  const rows = near.map(s => {
    const walk = walking?.get(s.id) ?? null;
    return { ...s, walk, detour: isDetour(s.straightMi, walk?.miles) };
  });
  const mins = (r) => r.walk?.minutes ?? r.straightMi * 20;     // 3 mph for a row the router did not return
  rows.sort((a, b) => mins(a) - mins(b) || a.name.localeCompare(b.name));
  return { rows: rows.slice(0, SHOWN), walkingAvailable: !!walking, walkingReason: walking ? undefined : reason };
}

const walkCell = (r, walkingAvailable) => {
  if (r.walk) return `${r.walk.miles.toFixed(1)} mi · ${Math.round(r.walk.minutes)} min${r.detour ? ' ⚠' : ''}`;
  return walkingAvailable ? `${r.straightMi} mi (straight line)` : `${r.straightMi} mi*`;
};

/** The B4 body (markdown). */
export function renderStationsSection(result, where = 'the postcode') {
  if (!result) return '_Stations could not be looked up for this area right now. Check the nearest station and bus routes yourself before relying on a commute._';
  const { rows, walkingAvailable, walkingReason } = result;
  if (!rows.length) return `_No rail, Tube, DLR or tram station within ${STATION_RADIUS_MILES} miles of ${where}. Check bus routes yourself: we do not show buses yet._`;
  const L = [`The nearest rail, Tube, DLR and tram stations to ${where}, by walking time (within ${STATION_RADIUS_MILES} miles as the crow flies).\n`, '| Station | Type | Walk |', '|---|---|---:|'];
  for (const r of rows) L.push(`| **${r.name}** | ${MODE_LABEL[r.mode] ?? r.mode} | ${walkCell(r, walkingAvailable)} |`);
  L.push('');
  if (rows.some(r => r.detour)) L.push('⚠ The walk is at least 1.5 times the straight-line distance (a river, railway or tunnel is in the way).\n');
  if (!walkingAvailable) L.push(`_*Straight-line distances (the walking-route service did not answer${walkingReason ? `: ${walkingReason}` : ''}). Rivers, railways and tunnels can make the real walk much longer._\n`);
  L.push('_**Stations only.** We do not have timetables, how often trains run, which lines call, or journey times to anywhere, so this shows how close you are to a station, not how good the service is. Some stations also have Underground or DLR services that the register does not list separately. Check the services at your nearest stations before relying on a commute. Bus routes are not shown. Station positions: NaPTAN (Department for Transport); walking routes: OpenStreetMap._');
  return L.join('\n');
}

/** Compact facts for the model, so it cannot invent transport claims. */
export function stationsModelBlock(result) {
  if (!result || !result.rows.length) return '\n\n## Stations\nNo station data was retrieved or none is within 2 miles. Make no claim about rail, Tube or tram access.\n';
  const lines = result.rows.slice(0, 5).map(r => `- ${r.name} (${r.mode === 'rail' ? 'rail station' : r.mode === 'tram' ? 'tram stop' : 'Underground/DLR/metro stop'}): ${r.walk ? `${r.walk.miles.toFixed(1)} mi, ${Math.round(r.walk.minutes)} min walk${r.detour ? ' (LONG DETOUR)' : ''}` : `${r.straightMi} mi straight line`}`);
  return `\n\n## Stations (already shown to the user as section B4)\n${lines.join('\n')}\nThese show where the nearest stations are. We have NO timetables, service frequency, line information or journey times: do not claim any, and do not call the area well or poorly connected on this alone.\n`;
}
