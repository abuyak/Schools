import { adminKeyMatches } from '../../admin-key.js';

describe('adminKeyMatches (the admin-only overrides are guarded by one key)', () => {
  test('the right key matches', () => { expect(adminKeyMatches('s3cret-Key', 's3cret-Key')).toBe(true); });
  test('a wrong key, a near miss, a longer or shorter one, another case: no', () => {
    for (const g of ['s3cret-Kez', 's3cret-Key ', 's3cret-Ke', 'S3CRET-KEY', 'x']) expect(adminKeyMatches(g, 's3cret-Key')).toBe(false);
  });
  test('nothing configured: nothing matches, not even an empty or missing guess', () => {
    for (const cfg of [undefined, null, '', 0]) for (const g of [undefined, '', 'x', null]) expect(adminKeyMatches(g, cfg)).toBe(false);
  });
  test('a guess that is not a string (a number, an object, an array that prints like the key) never matches', () => {
    for (const g of [123, {}, ['s3cret-Key'], true]) expect(adminKeyMatches(g, 's3cret-Key')).toBe(false);
    expect(adminKeyMatches(['s3cret-Key'], 's3cret-Key')).toBe(false);
  });
});
