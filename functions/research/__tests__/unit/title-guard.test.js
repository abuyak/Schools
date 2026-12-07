import { titleWithOwnAuthority } from '../../title-guard.js';

const KNOWN = new Set(['haringey', 'merton', 'surrey', 'city of london']);

describe('titleWithOwnAuthority (a model-written title must carry the school\'s own local authority)', () => {
  test('a wrong local authority in the brackets is replaced (live: Fortismere School (Merton))', () => {
    expect(titleWithOwnAuthority('Fortismere School (Merton)', 'Haringey', KNOWN)).toBe('Fortismere School (Haringey)');
  });
  test('the right one, in any case, is left alone', () => {
    expect(titleWithOwnAuthority('Fortismere School (Haringey)', 'Haringey', KNOWN)).toBe('Fortismere School (Haringey)');
    expect(titleWithOwnAuthority('Fortismere School (haringey)', 'Haringey', KNOWN)).toBe('Fortismere School (haringey)');
  });
  test('a bracket that is not a local authority is left alone', () => {
    expect(titleWithOwnAuthority('Reigate School (Academy)', 'Surrey', KNOWN)).toBe('Reigate School (Academy)');
    expect(titleWithOwnAuthority('Oasis (Year 7 entry)', 'Surrey', KNOWN)).toBe('Oasis (Year 7 entry)');
  });
  test('no brackets, no title, or no known authority: unchanged', () => {
    expect(titleWithOwnAuthority('Fortismere School', 'Haringey', KNOWN)).toBe('Fortismere School');
    expect(titleWithOwnAuthority('', 'Haringey', KNOWN)).toBe('');
    expect(titleWithOwnAuthority('Fortismere School (Merton)', null, KNOWN)).toBe('Fortismere School (Merton)');
    expect(titleWithOwnAuthority(undefined, 'Haringey', KNOWN)).toBe('');
  });
  test('only the final brackets are looked at', () => {
    expect(titleWithOwnAuthority('St Mary (Merton) Primary School (Surrey)', 'Surrey', KNOWN)).toBe('St Mary (Merton) Primary School (Surrey)');
  });
  test('with the bundled register: Merton is a real authority name, a made-up one is not', () => {
    expect(titleWithOwnAuthority('X School (Merton)', 'Haringey')).toBe('X School (Haringey)');
    expect(titleWithOwnAuthority('X School (Narnia)', 'Haringey')).toBe('X School (Narnia)');
  });
});
