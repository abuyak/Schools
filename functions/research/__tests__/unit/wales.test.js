import { walesInText, maybeWelshPostcode, isWelshPostcode, anyWelshSchool } from '../../wales.js';

describe('walesInText', () => {
  test.each([
    'Tell me about Ysgol Bro Morgannwg', 'Schools in Wales', 'A Welsh medium primary near Swansea', 'Compare Cardiff High and Llanishen High',
    'schools in cymru', 'What are the schools like near Aberystwyth?',
  ])('Wales: %s', (q) => expect(walesInText(q)).toBe(true));

  test.each([
    'Tell me about Redriff Primary School', 'What are the schools like near Belsize Park?', 'Reigate Grammar vs Royal Alexandra',
    'A school near Newport Pagnell', 'Prince of Wales Primary School in Southwark', 'Schools near New South Wales Road, Leeds',
    'Tell me about Redriff Primary. What matters to me: I want a Welsh choir and good music',
  ])('not Wales: %s', (q) => expect(walesInText(q)).toBe(false));
});

describe('maybeWelshPostcode', () => {
  test('only a postcode area that can be Welsh is looked up', () => {
    expect(maybeWelshPostcode('near CF10 1AA')).toBe('CF10 1AA');
    expect(maybeWelshPostcode('near NP20')).toBe('NP20');
    expect(maybeWelshPostcode('near SE16 5LQ')).toBe(null);
  });
});

describe('isWelshPostcode', () => {
  const says = (country) => async () => ({ result: { country } });
  test('a full postcode in Wales', async () => expect(await isWelshPostcode('CF10 1AA', says('Wales'))).toBe(true));
  test('a full postcode in England', async () => expect(await isWelshPostcode('GL1 1AA', says('England'))).toBe(false));
  test('an outward code wholly in Wales', async () => expect(await isWelshPostcode('SA1', says(['Wales']))).toBe(true));
  test('an outward code across the border is NOT treated as Wales', async () => expect(await isWelshPostcode('SY10', says(['England', 'Wales']))).toBe(false));
  test('an unanswered lookup is not Wales', async () => expect(await isWelshPostcode('CF10 1AA', async () => null)).toBe(false));
  test('an area that cannot be Welsh makes no request at all', async () => {
    const calls = []; await isWelshPostcode('SE16 5LQ', async (u) => { calls.push(u); return null; });
    expect(calls).toHaveLength(0);
  });
});

describe('anyWelshSchool', () => {
  test('a found school at a Welsh postcode', async () => expect(await anyWelshSchool([{ identity: { postcode: 'NP20 1AA' } }], async () => ({ result: { country: 'Wales' } }))).toBe(true));
  test('schools with no postcode, or English ones', async () => expect(await anyWelshSchool([{ identity: {} }, { identity: { postcode: 'SE16 6SS' } }], async () => ({ result: { country: 'Wales' } }))).toBe(false));
});
