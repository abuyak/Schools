/**
 * build-stations-index.mjs
 *
 * Builds sources/stations-uk.json: every UK rail station and metro/tram/Underground/DLR station, one entry each, with its
 * position, for Branch 3's "B4. Connectivity" (stations.js). Source: NaPTAN, the DfT's national register of public transport
 * access points (naptan.api.dft.gov.uk: free, no key). The national file is ~100 MB, so it is streamed and filtered here, at build
 * time, and only ~4,000 small records are shipped with the Lambda (the project's bundled-data pattern: no request-time cost).
 *
 * NaPTAN models a station as several ENTRANCES. We keep two stop types:
 *   RSE  rail station entrance      -> mode "rail"   (National Rail, Overground, Elizabeth line: NaPTAN does not say which)
 *   TMU  tram / metro / underground -> mode "metro"  (Tube, DLR, trams, Tyne and Wear Metro, Glasgow Subway ...)
 * and group entrances with the same name and mode that are within 500 m into one station at their average position.
 *
 * NOT in the data: timetables, service frequency, which lines call. The page says so.
 *
 * Run (needs network; the file is ~100 MB):   node scripts/build-stations-index.mjs
 * Refresh: a few times a year is plenty (stations rarely change). Not run in CI.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL_ALL = 'https://naptan.api.dft.gov.uk/v1/access-nodes?dataFormat=csv';
const KEEP = { RSE: 'rail', TMU: 'metro' };
const GROUP_METRES = 500;

/** Splits one CSV line, honouring double quotes ("a, b" stays one field; "" is an escaped quote). */
export function splitCsvLine(line) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

const metres = (a, b) => {
  const R = 6371000, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/** "Canada Water Station" -> "Canada Water"; "Abbey Road DLR Station" is kept (the DLR is information). */
export function cleanName(name) {
  return name.replace(/\s+(Rail|Railway|Underground|Tram)?\s*Station$/i, '').replace(/\s+Station$/i, '').trim() || name;
}

/** Metro stops: trams are recognisable by name; Tube, DLR and other metros are NOT reliably (NaPTAN does not say), so they share one label. */
export function metroKind(name) {
  return /tram|metrolink|supertram/i.test(name) ? 'tram' : 'metro';
}

/**
 * @param {{name:string, mode:'rail'|'metro', lat:number, lon:number}[]} entrances
 * @returns {{n:string, m:'rail'|'metro'|'tram', la:number, lo:number}[]} one per station, sorted by name
 */
export function groupEntrances(entrances) {
  const byKey = new Map();
  for (const e of entrances) {
    const kind = e.mode === 'metro' ? metroKind(e.name) : 'rail';
    const key = `${cleanName(e.name).toLowerCase()}|${kind}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push({ ...e, kind });
  }
  const out = [];
  for (const list of byKey.values()) {
    // a name can recur in two towns: cluster by distance, so "Newport" or "Park Street" does not become one station
    const clusters = [];
    for (const e of list) {
      const c = clusters.find(cl => metres({ lat: cl.lat / cl.items.length, lon: cl.lon / cl.items.length }, e) <= GROUP_METRES);
      if (c) { c.items.push(e); c.lat += e.lat; c.lon += e.lon; } else clusters.push({ items: [e], lat: e.lat, lon: e.lon });
    }
    for (const c of clusters) {
      out.push({ n: cleanName(c.items[0].name), m: c.items[0].kind, la: Math.round((c.lat / c.items.length) * 1e5) / 1e5, lo: Math.round((c.lon / c.items.length) * 1e5) / 1e5 });
    }
  }
  return out.sort((a, b) => a.n.localeCompare(b.n) || a.m.localeCompare(b.m));
}

async function main() {
  console.log('Downloading NaPTAN (~100 MB) ...');
  const res = await fetch(URL_ALL, { headers: { 'User-Agent': 'SchoolScanner build' } });
  if (!res.ok) throw new Error(`NaPTAN HTTP ${res.status}`);
  const decoder = new TextDecoder('utf-8');
  let head = null, col = null, rest = '', rows = 0;
  const entrances = [];
  const take = (line) => {
    if (!line.trim()) return;
    const f = splitCsvLine(line);
    if (!head) { head = f.map(h => h.replace(/^﻿/, '')); col = Object.fromEntries(head.map((h, i) => [h, i])); return; }
    rows++;
    const mode = KEEP[f[col.StopType]];
    if (!mode) return;
    if (f[col.Status] && f[col.Status] !== 'active') return;
    const lat = parseFloat(f[col.Latitude]), lon = parseFloat(f[col.Longitude]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    entrances.push({ name: f[col.CommonName], mode, lat, lon });
  };
  for await (const chunk of res.body) {
    rest += decoder.decode(chunk, { stream: true });
    const lines = rest.split('\n'); rest = lines.pop();
    for (const l of lines) take(l.replace(/\r$/, ''));
  }
  if (rest) take(rest);
  const stations = groupEntrances(entrances);
  const by = stations.reduce((m, s) => (m[s.m] = (m[s.m] ?? 0) + 1, m), {});
  console.log(`${rows.toLocaleString()} stops read, ${entrances.length} entrances -> ${stations.length} stations`, by);
  if (stations.length < 1500) throw new Error('far fewer stations than expected: refusing to overwrite the bundled file');
  const dest = path.join(ROOT, 'sources', 'stations-uk.json');
  fs.writeFileSync(dest, JSON.stringify({ _generated: new Date().toISOString(), _source: 'NaPTAN (DfT), stop types RSE and TMU', _note: 'Generated by scripts/build-stations-index.mjs. Do not edit by hand.', stations }) + '\n');
  console.log(`Wrote ${dest} (${(fs.statSync(dest).size / 1024).toFixed(0)} KB)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e); process.exit(1); });
