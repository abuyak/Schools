/** SEO basics baked into the page (no domain needed): title, description, social tags, structured data, static text, robots. */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { FEATURES } from '../../features.js';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../web');
const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
const meta = (attr, name) => (html.match(new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`)) || [])[1];

describe('SEO basics in index.html', () => {
  test('title is descriptive and short enough to show in a result', () => {
    const title = html.match(/<title>([^<]*)<\/title>/)[1];
    expect(title.length).toBeLessThanOrEqual(60);
    expect(title).toMatch(/compare/i);
    expect(title).toMatch(/UK schools/i);
  });
  test('meta description is 70-160 characters and names what the service does', () => {
    const d = meta('name', 'description');
    expect(d.length).toBeGreaterThanOrEqual(70);
    expect(d.length).toBeLessThanOrEqual(160);
    expect(d).toMatch(/Ofsted/);
    expect(d).toMatch(/compare/i);
  });
  test('Open Graph and Twitter tags are present, and the page names its one canonical address', () => {
    for (const k of ['og:title', 'og:description', 'og:type', 'og:locale']) expect(meta('property', k)).toBeTruthy();
    expect(meta('name', 'twitter:card')).toBeTruthy();
    expect(html).toContain('<link rel="canonical" href="https://schoolscanner.co.uk/">');
    expect(meta('property', 'og:url')).toBe('https://schoolscanner.co.uk/');
  });
  test('sitemap.xml lists the home page on the canonical domain, and robots.txt points to it', () => {
    const x = fs.readFileSync(path.join(WEB, 'sitemap.xml'), 'utf8');
    expect(x).toContain('<loc>https://schoolscanner.co.uk/</loc>');
    expect(fs.readFileSync(path.join(WEB, 'robots.txt'), 'utf8')).toContain('Sitemap: https://schoolscanner.co.uk/sitemap.xml');
  });
  test('schema.org JSON-LD parses and describes a web application', () => {
    const raw = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1];
    const data = JSON.parse(raw);
    expect(data['@type']).toBe('WebApplication');
    expect(data.inLanguage).toBe('en-GB');
  });
  test('the page has real text for search engines: one h1, a heading for each path that is switched on and for the sources, 150+ words', () => {
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    const about = html.match(/<section class="about"[\s\S]*?<\/section>/)[0];
    for (const h of ['Check a school', 'Compare two schools', 'Check an area', 'Where the information comes from']) expect(about).toContain(h);
    expect(about.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length).toBeGreaterThanOrEqual(150);
  });
  test('the page never advertises a path that is switched off (live feedback: the back-up option was listed while Branch 4 was off)', () => {
    // Branch 4 is "Plan backup options". While it is off by default nothing in the page text, description or structured data may offer it.
    // When it is switched on by default this fails: add the path back to the text on purpose.
    // (the Branch 4 tab button itself is in the page and the page hides it while the feature is off, so it is left out of this check)
    const withoutTab = html.replace(/<button[^>]*data-branch="prompt_branch_4"[^>]*>[^<]*<\/button>/, '');
    if (FEATURES['branch.4'].default === false) expect(withoutTab).not.toMatch(/back-?up/i);
  });
  test('the About text sits inside the results card, so it is as wide as the feedback form, and is small print', () => {
    const results = html.match(/<section class="results"[\s\S]*<\/section>\s*<\/main>/)[0];
    expect(results).toContain('class="about"');
    expect(results.indexOf('id="feedback-panel"')).toBeLessThan(results.indexOf('class="about"'));
    expect(fs.readFileSync(path.join(WEB, 'styles.css'), 'utf8')).toMatch(/\.about \{[^}]*font-size: 0\.78rem/);
  });
  test('the email box shows its whole hint (a long placeholder was cut off in the narrow box)', () => {
    const ph = html.match(/id="feedback-email"[^>]*placeholder="([^"]*)"/)[1];
    expect(ph.length).toBeLessThanOrEqual(20);
  });
  test('the sentence under the form says only what the code does (no location is stored; no claim that no personal information is collected)', () => {
    const note = html.match(/<p class="privacy-notice">([\s\S]*?)<\/p>/)[1].replace(/<[^>]+>/g, '');
    expect(note).not.toMatch(/location/i);
    expect(note).not.toMatch(/no personal information/i);
    expect(note).toMatch(/saved/i);
    expect(note).toMatch(/personal details/i);
  });
  test('the page can be indexed; the API docs page cannot', () => {
    expect(html).not.toMatch(/noindex/);
    expect(fs.readFileSync(path.join(WEB, 'api-docs.html'), 'utf8')).toMatch(/<meta name="robots" content="noindex/);
  });
  test('robots.txt allows the site and keeps the API docs out', () => {
    const r = fs.readFileSync(path.join(WEB, 'robots.txt'), 'utf8');
    expect(r).toMatch(/User-agent: \*/);
    expect(r).toMatch(/Allow: \//);
    expect(r).toMatch(/Disallow: \/api-docs\.html/);
  });
});
