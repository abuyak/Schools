/** source-tracking.js: the values the page sends about where a visit came from are cleaned before they are logged. */
import { cleanTag, cleanTerm, cleanSource, MAX_TAG, MAX_CAMPAIGN, MAX_REF, MAX_TERM } from '../../source-tracking.js';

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

describe('cleanTerm: utm_term (the keyword an advert matched)', () => {
  test.each([
    ['choosing a primary school', 'choosing-a-primary-school'], ['Choosing A Primary School', 'choosing-a-primary-school'], ['eadmissions', 'eadmissions'],
    ["is my child's school good", 'is-my-childs-school-good'], ['is my child\u2019s school good', 'is-my-childs-school-good'], ['school comparison tool', 'school-comparison-tool'],
    ['11+', ''], ['choosing+a+school', ''],              // a literal plus never reaches the server (the page turns + into a space); if one does, it is dropped, never half-kept
  ])('%j -> %j', (v, want) => expect(cleanTerm(v)).toBe(want));

  test('apostrophes are the only thing relaxed: quotes, markup, brackets and line breaks still drop the whole value', () => {
    for (const bad of ['"choosing a primary school"', '[school comparison tool]', '<b>x</b>', 'a;b', 'a/b', 'x"y', '${x}', 'caf\u00e9']) expect(cleanTerm(bad)).toBe('');
  });
  test('the limit is 80 characters', () => {
    expect(cleanTerm('a'.repeat(MAX_TERM))).toHaveLength(MAX_TERM);
    expect(cleanTerm('a'.repeat(MAX_TERM + 1))).toBe('');
  });
  test('not a string: dropped', () => { for (const v of [undefined, null, 5, {}, ['a']]) expect(cleanTerm(v)).toBe(''); });

  test('cleanSource carries it as utm_term, alongside the others, and an unusable one never takes the others with it', () => {
    expect(cleanSource({ source: 'google', medium: 'cpc', campaign: 'primary-deadline-jan', term: "Is my child's school good" }))
      .toEqual({ utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'primary-deadline-jan', utm_term: 'is-my-childs-school-good' });
    expect(cleanSource({ source: 'google', term: '<script>' })).toEqual({ utm_source: 'google' });
  });
});
