/**
 * The guard rails around the feature registry (features.js):
 *   - the registry is well formed;
 *   - the page's built-in defaults equal the server's, and the page offers exactly the branches the registry has;
 *   - EVERY feature has an "on" test and an "off" test somewhere in the suite. Add a feature without both and this fails.
 * A test counts if its title starts "[flag <id> on]" / "[flag <id> off]", or it is flagTest('<id>', 'on'|'off', ...).
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { FEATURES, BRANCH_FEATURES } from '../../features.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TESTS = path.join(HERE, '..');
const WEB = path.join(HERE, '..', '..', '..', '..', 'web');
const ids = Object.keys(FEATURES);

describe('the registry is well formed', () => {
  test('ids are lowercase dotted words; every feature has a label, a kind and a boolean default', () => {
    for (const [id, f] of Object.entries(FEATURES)) {
      expect(id).toMatch(/^[a-z0-9_]+\.[a-z0-9_.]+$/);
      expect(typeof f.label).toBe('string'); expect(f.label.length).toBeGreaterThan(5);
      expect(['branch', 'platform', 'section', 'lookup']).toContain(f.kind);
      expect(typeof f.default).toBe('boolean');
    }
  });
  test('every parent exists, and there are no cycles', () => {
    for (const [id, f] of Object.entries(FEATURES)) {
      const seen = new Set([id]); let p = f.parent;
      while (p) { expect(FEATURES[p]).toBeDefined(); expect(seen.has(p)).toBe(false); seen.add(p); p = FEATURES[p].parent; }
    }
  });
  test('a section or lookup always has a parent (a branch or another section), so switching the branch off takes it with it', () => {
    for (const [id, f] of Object.entries(FEATURES)) if (f.kind === 'section' || f.kind === 'lookup') expect([id, f.parent]).not.toEqual([id, null]);
  });
});

describe('the page and the server agree', () => {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(WEB, 'feature-defaults.js'), 'utf8'), sandbox);
  const pageDefaults = sandbox.window.SS_FEATURE_DEFAULTS;

  test('web/feature-defaults.js has exactly the registry\'s features, with the registry\'s defaults', () => {
    // the page only needs the features it acts on itself: the branch cards and the platform features (lookups and sections are the server's)
    expect(pageDefaults).toEqual(Object.fromEntries(Object.entries(FEATURES).filter(([, f]) => f.kind === 'branch' || f.kind === 'platform').map(([id, f]) => [id, f.default])));
  });
  test('index.html offers exactly the four branch cards the registry has', () => {
    const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
    const cards = [...html.matchAll(/data-branch="(prompt_branch_\d+)"/g)].map(m => m[1]);
    expect(cards.sort()).toEqual(Object.keys(BRANCH_FEATURES).sort());
  });
  test('index.html loads the defaults before the app', () => {
    const html = fs.readFileSync(path.join(WEB, 'index.html'), 'utf8');
    expect(html.indexOf('feature-defaults.js')).toBeGreaterThan(-1);
    expect(html.indexOf('feature-defaults.js')).toBeLessThan(html.indexOf('app.js'));
  });
});

describe('EVERY feature has an "on" test and an "off" test', () => {
  const files = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!['fixtures', 'support', 'node_modules'].includes(e.name)) walk(p); }
      else if (/\.test\.js$/.test(e.name) && e.name !== 'feature-coverage.test.js') files.push(p);
    }
  })(TESTS);

  const found = new Set();
  for (const f of files) {
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      const t = /^\s*(?:test|it)\(\s*[`'"]\[flag ([a-z0-9_.]+) (on|off)\]/.exec(line);
      if (t) found.add(`${t[1]} ${t[2]}`);
      const h = /^\s*flagTest\(\s*'([a-z0-9_.]+)'\s*,\s*'(on|off)'/.exec(line);
      if (h) found.add(`${h[1]} ${h[2]}`);
    }
  }

  test.each(ids)('%s', (id) => {
    expect({ id, on: found.has(`${id} on`), off: found.has(`${id} off`) }).toEqual({ id, on: true, off: true });
  });
  test('no test is tagged with a feature that does not exist (a renamed or removed flag)', () => {
    const unknown = [...found].map(x => x.split(' ')[0]).filter(id => !FEATURES[id]);
    expect(unknown).toEqual([]);
  });
});
