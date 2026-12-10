/**
 * The published privacy notice (web/privacy.html), generated from docs/privacy-notice-DRAFT.md by scripts/build-privacy-page.mjs.
 * Published 2026-12-08 (updated 2026-12-10: where a visit came from), together with the visitor address in the log lines (feature platform.log_ip, on by default from the same release).
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { render, noticeMarkdown, SOURCE, TARGET } from '../../../../scripts/build-privacy-page.mjs';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../web');
const md = fs.readFileSync(SOURCE, 'utf8');
const page = fs.readFileSync(TARGET, 'utf8');
const text = page.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

describe('web/privacy.html', () => {
  test('is exactly what the generator makes from the notice in the .md (edit the .md, run scripts/build-privacy-page.mjs)', () => {
    expect(page).toBe(render(md));
  });

  test('says who runs the service, with the company details from Companies House', () => {
    expect(text).toContain('Diligent QA Limited');
    expect(text).toContain('11303851');
    expect(text).toContain('Apollo House, Hallam Way, Whitehills Business Park, Blackpool, FY4 5FS');
    expect(page).toContain('<a href="mailto:hello@schoolscanner.co.uk">hello@schoolscanner.co.uk</a>');
  });

  test('tells the visitor what the code does: the address is kept in the logs, kept indefinitely; no cookies; the daily count for three days', () => {
    expect(text).toMatch(/IP addresses are now kept in the logs/);
    expect(text).toMatch(/kept indefinitely/);
    expect(text).toMatch(/We do not use cookies/);
    expect(text).toMatch(/about 3 days, then deleted automatically/);
    expect(text).toContain('Last updated: 10 December 2026.');
  });

  test('has no unfinished notes: no square brackets, no feature-flag or internal wording, no "for now"', () => {
    expect(text).not.toMatch(/[\[\]]/);
    expect(text).not.toMatch(/platform\.|feature flag|applies once|owner to decide|DRAFT|TODO/i);
    expect(text).not.toMatch(/\bfor now\b/i);
  });

  test('shows only the notice, never the owner\'s notes', () => {
    expect(text).not.toMatch(/For the owner|what I could not check/i);
    expect(noticeMarkdown(md)).not.toMatch(/## For the owner/);
  });

  test('is a proper page: language, title, canonical address, a link back, skip link, and no script or inline style (the site\'s content security policy forbids them)', () => {
    expect(page).toContain('<html lang="en-GB">');
    expect(page).toContain('<title>Privacy notice - School Scanner</title>');
    expect(page).toContain('<link rel="canonical" href="https://schoolscanner.co.uk/privacy.html">');
    expect(page).toContain('class="skip-link"');
    expect(page).toMatch(/<a href="\.\/">/);
    expect(page).not.toMatch(/<script|style=|onclick=/i);
    expect(page.match(/<h1>/g)).toHaveLength(1);
    expect(page.match(/<h2>/g)).toHaveLength(9);
  });

  test('every table has a header row and the tables are in a scrollable, labelled region (phones)', () => {
    const tables = page.match(/<table[\s\S]*?<\/table>/g) ?? [];
    expect(tables).toHaveLength(2);       // what is collected; who else sees it
    for (const t of tables) expect(t).toMatch(/<thead><tr><th scope="col">/);
    expect(page.match(/class="table-scroll" role="region"/g)).toHaveLength(2);
  });

  test('is linked from the main page, listed in the sitemap, and indexable', () => {
    expect(fs.readFileSync(path.join(WEB, 'index.html'), 'utf8')).toContain('<a href="privacy.html">Privacy notice</a>');
    expect(fs.readFileSync(path.join(WEB, 'sitemap.xml'), 'utf8')).toContain('<loc>https://schoolscanner.co.uk/privacy.html</loc>');
    expect(page).not.toMatch(/noindex/);
  });
});
