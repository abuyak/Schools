/** source-tracking.js: the values the page sends about where a visit came from are cleaned before they are logged. */
import { cleanTag, cleanSource, MAX_TAG, MAX_CAMPAIGN, MAX_REF } from '../../source-tracking.js';

describe('cleanTag', () => {
  test.each([
    ['facebook', 'facebook'], ['Facebook', 'facebook'], ['FB_Ads', 'fb_ads'], ['primary-deadline-jan', 'primary-deadline-jan'], ['paid.social', 'paid.social'],
    ['  facebook  ', 'facebook'], ['primary deadline jan', 'primary-deadline-jan'], ['a  b', 'a-b'], ['2027', '2027'],
    ['a\nb', 'a-b'], ['a\r\nb', 'a-b'],            // whitespace of any kind becomes a hyphen: no line break can reach a log line
  ])('keeps %j as %j', (v, want) => expect(cleanTag(v)).toBe(want));

  test.each([
    [''], ['   '], ['<script>alert(1)</script>'], ['x"y'], ["x'y"], ['a;b'], ['a/b'], ['a?b=c'], ['a&b'], ['a%20b'], ['a{b}'], ['a`b'],
    ['café'], ['日本'], ['a\u0000b'], ['a‮b'], ['${jndi:ldap://x}'], ['x'.repeat(MAX_TAG + 1)],
  ])('drops %j (not usable)', (v) => expect(cleanTag(v)).toBe(''));

  test('anything that is not a string is dropped', () => {
    for (const v of [undefined, null, 42, true, {}, [], ['a'], () => 'a']) expect(cleanTag(v)).toBe('');
  });
  test('the length limit is per value: exactly the limit is kept, one more is not', () => {
    expect(cleanTag('a'.repeat(MAX_TAG))).toHaveLength(MAX_TAG);
    expect(cleanTag('a'.repeat(MAX_TAG + 1))).toBe('');
    expect(cleanTag('a'.repeat(MAX_CAMPAIGN), MAX_CAMPAIGN)).toHaveLength(MAX_CAMPAIGN);
    expect(cleanTag('a'.repeat(MAX_CAMPAIGN + 1), MAX_CAMPAIGN)).toBe('');
  });
});

describe('cleanSource', () => {
  test('maps the page\'s four fields to prefixed log fields, cleaned', () => {
    expect(cleanSource({ source: 'Facebook', medium: 'paid', campaign: 'Primary Deadline Jan', ref: 'm.facebook.com' }))
      .toEqual({ utm_source: 'facebook', utm_medium: 'paid', utm_campaign: 'primary-deadline-jan', ref_host: 'm.facebook.com' });
  });
  test('only usable values are present; one bad value does not take the others with it', () => {
    expect(cleanSource({ source: 'facebook', medium: '<b>', campaign: '', ref: 'x'.repeat(MAX_REF + 1) })).toEqual({ utm_source: 'facebook' });
  });
  test('nothing in, nothing out', () => {
    for (const v of [undefined, null, 'facebook', 7, [], {}, { other: 'x' }, { source: 5 }]) expect(cleanSource(v)).toEqual({});
  });
  test('unknown fields are ignored and cannot add log fields (no prototype or extra keys)', () => {
    const out = cleanSource({ source: 'a', event: 'fake', ip: '1.2.3.4', __proto__: { utm_medium: 'x' }, status: 'completed', 'utm_source': 'overwritten' });
    expect(out).toEqual({ utm_source: 'a' });
    expect(Object.keys(out)).toEqual(['utm_source']);
  });
  test('JSON-encoding what comes out never needs escaping (safe in a log line)', () => {
    const out = cleanSource({ source: 'a.b_c-d', medium: 'e', campaign: 'f', ref: 'g.h' });
    for (const v of Object.values(out)) expect(JSON.stringify(v)).toBe(`"${v}"`);
  });
});
