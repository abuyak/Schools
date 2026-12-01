/**
 * GIAS establishment page → getGIASDetails (A1: admissions policy, religious character, website).
 * Fixture: the real page for Caterham School (URN 125427), recorded 2026-12-01.
 *
 * Regression: the website value kept GIAS's visually-hidden link text, "(opens in new tab)", so the independent
 * fees scraper requested "http://www.caterhamschool.co.uk (opens in new tab)/fees" and never found fees.
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { getGIASDetails } from '../../govuk.js';

const __dir = dirname(fileURLToPath(import.meta.url));
const PAGE = readFileSync(join(__dir, '..', 'fixtures', 'gias', '125427-details.html'), 'utf8');

describe('getGIASDetails on the real Caterham page', () => {
  const realFetch = global.fetch;
  beforeEach(() => { global.fetch = async () => ({ ok: true, status: 200, text: async () => PAGE }); });
  afterEach(() => { global.fetch = realFetch; });

  test('reads admissions policy, religious character and local authority', async () => {
    const d = await getGIASDetails('125427');
    expect(d).toMatchObject({ admissionsPolicy: 'Selective', religiousCharacter: 'Christian' });
    expect(d.la).toMatch(/Surrey/);
  });

  test('the website is a clean URL: no "(opens in new tab)" link text', async () => {
    const { website } = await getGIASDetails('125427');
    expect(website).toBe('http://www.caterhamschool.co.uk');
    expect(() => new URL(`${website}/fees`)).not.toThrow();
    expect(new URL(`${website}/fees`).hostname).toBe('www.caterhamschool.co.uk');
  });

  test('an unrecognisable page returns null and logs govuk_gias_detail_empty', async () => {
    global.fetch = async () => ({ ok: true, status: 200, text: async () => '<html><body>nothing here</body></html>' });
    const lines = []; const real = console.log; console.log = (...a) => lines.push(a.join(' '));
    let r; try { r = await getGIASDetails('999999'); } finally { console.log = real; }
    expect(r).toBeNull();
    expect(lines.join('\n')).toContain('govuk_gias_detail_empty');
  });
});
