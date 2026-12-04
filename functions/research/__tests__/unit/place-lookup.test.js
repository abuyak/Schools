// Branch 3 with an area NAME instead of a postcode (seen live 2026-12-04: "Schools near Bellsize Park London" got no official data at all).
import { placePhrase, resolvePlace, nearestPostcode, NEEDS_POSTCODE } from '../../place-lookup.js';

describe('placePhrase: which place the parent means', () => {
  test.each([
    ['What are the schools like near Belsize Park?', 'Belsize Park'],
    ['What are the schools like near Belsize Park, London?', 'Belsize Park, London'],
    ['What are the schools like near Hampstead? What matters to me: a good primary', 'Hampstead'],
    ['Schools around Kingston upon Thames', 'Kingston upon Thames'],
    ['Tell me about schools in West Didsbury.', 'West Didsbury'],
    ['Belsize Park', 'Belsize Park'],
    ['What are the schools like near the area of Swiss Cottage?', 'Swiss Cottage'],
  ])('%s -> %s', (q, expected) => expect(placePhrase(q)).toBe(expected));
  test('nothing usable gives an empty phrase', () => {
    expect(placePhrase('')).toBe('');
    expect(placePhrase(undefined)).toBe('');
    expect(placePhrase('x')).toBe('');
    expect(placePhrase('a'.repeat(200))).toBe('');
  });
});

describe('resolvePlace', () => {
  const OS = { result: [{ name_1: 'Didsbury', latitude: 53.4175, longitude: -2.2304 }] };
  const OSM = [{ lat: '51.5474', lon: '-0.1683', display_name: 'Belsize Park, London' }];
  test('the Ordnance Survey place list answers first, and OpenStreetMap is not asked', async () => {
    const urls = []; const fetchJson = async (u) => { urls.push(u); return OS; };
    expect(await resolvePlace('Didsbury', fetchJson)).toEqual({ lat: 53.4175, lon: -2.2304, name: 'Didsbury', source: 'postcodes.io' });
    expect(urls).toEqual(['https://api.postcodes.io/places?q=Didsbury&limit=1']);
  });
  test('a name the first list lacks falls back to OpenStreetMap, identified by name and limited to Great Britain', async () => {
    const calls = []; const fetchJson = async (u, h) => { calls.push({ u, h }); return u.includes('postcodes.io') ? { result: [] } : OSM; };
    expect(await resolvePlace('Belsize Park, London', fetchJson)).toEqual({ lat: 51.5474, lon: -0.1683, name: 'Belsize Park, London', source: 'openstreetmap' });
    expect(calls[1].u).toBe('https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=gb&limit=1&q=Belsize%20Park%2C%20London');
    expect(calls[1].h['User-Agent']).toMatch(/SchoolScanner/);
  });
  test('a place neither knows (a misspelling), a failed lookup or no phrase gives null', async () => {
    expect(await resolvePlace('Bellsize Park', async (u) => (u.includes('postcodes.io') ? { result: null } : []))).toBeNull();
    expect(await resolvePlace('Anywhere', async () => null)).toBeNull();
    expect(await resolvePlace('', async () => { throw new Error('should not be called'); })).toBeNull();
  });
  test('rubbish coordinates are not used', async () => {
    expect(await resolvePlace('X Y', async (u) => (u.includes('postcodes.io') ? { result: [{ latitude: null, longitude: 'abc' }] } : [{ lat: 'x', lon: 'y' }]))).toBeNull();
  });
});

describe('nearestPostcode', () => {
  test('asks for the single nearest postcode within 2 km; null when there is none or no point', async () => {
    const urls = []; const fetchJson = async (u) => { urls.push(u); return { result: [{ postcode: 'NW3 4JH' }] }; };
    expect(await nearestPostcode(51.5474, -0.1683, fetchJson)).toBe('NW3 4JH');
    expect(urls[0]).toBe('https://api.postcodes.io/postcodes?lon=-0.1683&lat=51.5474&limit=1&radius=2000');
    expect(await nearestPostcode(51.5, -0.1, async () => ({ result: null }))).toBeNull();
    expect(await nearestPostcode(null, -0.1, fetchJson)).toBeNull();
  });
});

test('the words for an unfound place ask for a postcode and give an example', () => {
  expect(NEEDS_POSTCODE.title).toBe('I could not find that place');
  expect(NEEDS_POSTCODE.summary).toMatch(/postcode/);
});
