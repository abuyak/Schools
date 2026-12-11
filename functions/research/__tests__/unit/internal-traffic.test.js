/** UNIT: our own traffic is marked, not counted (internal-traffic.js), and the dashboard leaves the marked lines out. */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';
import { parseInternalIps, isInternal, INTERNAL_SOURCE } from '../../internal-traffic.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

describe('parseInternalIps', () => {
  test('commas, spaces and semicolons separate; IPv4 and IPv6 are kept, lowercased', () => {
    expect([...parseInternalIps('1.2.3.4, 2001:DB8::1;5.6.7.8')]).toEqual(['1.2.3.4', '2001:db8::1', '5.6.7.8']);
  });
  test('"none", empty, undefined and anything that is not an address are ignored', () => {
    for (const v of ['none', '', undefined, null, 'localhost', '999.1.1.1', '1.2.3', '1.2.3.4/24', 'a,b,c']) expect(parseInternalIps(v).size).toBe(0);
  });
});

describe('isInternal', () => {
  const ips = parseInternalIps('1.2.3.4,2001:db8::1');
  test('an address on the list is internal (IPv6 case does not matter)', () => {
    expect(isInternal({ ip: '1.2.3.4', ips })).toBe(true);
    expect(isInternal({ ip: '2001:DB8::1', ips })).toBe(true);
    expect(isInternal({ ip: '1.2.3.5', ips })).toBe(false);
    expect(isInternal({ ip: null, ips })).toBe(false);
  });
  test('the utm_source=internal tag is internal from any address, in any case; another source is not', () => {
    expect(INTERNAL_SOURCE).toBe('internal');
    expect(isInternal({ ip: '9.9.9.9', utmSource: 'internal' })).toBe(true);
    expect(isInternal({ ip: '9.9.9.9', utmSource: 'Internal' })).toBe(true);
    expect(isInternal({ ip: '9.9.9.9', utmSource: 'google' })).toBe(false);
    expect(isInternal({ ip: '9.9.9.9' })).toBe(false);
  });
  test('with no list and no tag nobody is internal', () => {
    expect(isInternal({ ip: '1.2.3.4' })).toBe(false);
  });
});

describe('the dashboard in template.yaml', () => {
  const text = fs.readFileSync(path.join(ROOT, 'template.yaml'), 'utf8');
  // the dashboard body is JSON with ${...} substitutions: fill them in and parse it
  const start = text.indexOf('DashboardBody: !Sub');
  const body = text.slice(text.indexOf('{', start), text.indexOf('- FnName: !Ref ResearchFunction', start));
  const json = JSON.parse(body.replace(/\$\{AWS::Region\}/g, 'eu-west-2').replace(/\$\{FnName\}/g, 'fn'));
  const queries = json.widgets.map(w => w.properties.query);

  test('the dashboard body is valid JSON with widgets that all fit the 24-column grid', () => {
    expect(json.widgets.length).toBeGreaterThanOrEqual(9);
    for (const w of json.widgets) expect(w.x + w.width).toBeLessThanOrEqual(24);
  });
  test('EVERY widget query leaves out internal lines, and every question widget also leaves out smoke tests (the smoke tests ask questions, they send no feedback)', () => {
    for (const q of queries) {
      expect([q, /not ispresent\(internal\)/.test(q)]).toEqual([q, true]);
      if (/event = 'research_request'/.test(q)) expect([q, /not ispresent\(smoke\)/.test(q)]).toEqual([q, true]);
    }
  });
  test('no widget sorts by a function call: Logs Insights rejects `sort bin(1d)` (MalformedQueryException); a sort names a field or an alias', () => {
    for (const q of queries) expect([q, /\bsort\s+\w+\(/.test(q)]).toEqual([q, false]);
  });
  test('the feedback widgets read real feedback only: analytics events (page views, clicks) are not "feedback submissions" or "thumbs"', () => {
    const byTitle = (t) => json.widgets.find(w => w.properties.title.startsWith(t)).properties.query;
    expect(byTitle('Feedback submissions per day')).toMatch(/name = 'feedback_submit'/);
    expect(byTitle('Section feedback')).toMatch(/name = 'section_feedback'/);
    expect(byTitle('Bottom form submissions')).toMatch(/name = 'feedback_submit'/);
  });
  test('visits per day and the price chosen (fake door) are on the dashboard, reading their own events', () => {
    expect(queries.some(q => /name = 'page_view'/.test(q) && /count_distinct\(ip\) as visitors/.test(q))).toBe(true);
    expect(queries.some(q => /name = 'unlock_interest'/.test(q) && /by section/.test(q))).toBe(true);
  });
  test('the widgets do not overlap on the grid', () => {
    const boxes = json.widgets.map(w => [w.x, w.y, w.x + w.width, w.y + w.height]);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const [a, b] = [boxes[i], boxes[j]];
      expect([i, j, a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]]).toEqual([i, j, false]);
    }
  });
  test('every question widget also leaves out the three deploy smoke questions by their text (lines logged before the smoke tests were tagged have no mark), and keeps real questions', () => {
    const questionWidgets = queries.filter(q => /event = 'research_request'/.test(q));
    expect(questionWidgets.length).toBeGreaterThanOrEqual(6);
    for (const q of questionWidgets) {
      const m = /question not like \/(.+?)\/\)/.exec(q);
      expect([q, !!m]).toEqual([q, true]);
      const re = new RegExp(m[1]);
      for (const smoke of ['Tell me about Redriff Primary School', 'Redriff Primary School vs Reigate School', 'What are the schools like near SE16 5LQ? What matters to me: the school with the most drama students at GCSE', 'Tell me about Redriff Primary, City of London Academy.', 'Compare Redriff Primary, City of London Academy and Reigate School.']) expect([smoke, re.test(smoke)]).toEqual([smoke, true]);
      for (const real of ['Tell me about Reigate School', 'Tell me about Redriff Primary School in Southwark', 'Compare Redriff Primary School and Reigate School', 'What are the schools like near KT4 8PG?']) expect([real, re.test(real)]).toEqual([real, false]);
      expect(q).toMatch(/not ispresent\(question\) or/);       // a line with no question (a refused request) is still counted
    }
  });
  test('there is a questions-and-visitors widget', () => {
    expect(queries.some(q => /count_distinct\(ip\) as visitors/.test(q))).toBe(true);
  });
  test('the stack takes the address list as a parameter and hands it to the function; the repo holds no address', () => {
    const t = yaml.load(text, { schema: yaml.DEFAULT_SCHEMA.extend(['Ref', 'Sub', 'GetAtt', 'If', 'Equals', 'Not', 'Join', 'Select', 'FindInMap', 'Condition', 'And', 'Or', 'Base64', 'Cidr', 'ImportValue', 'Split', 'Transform'].flatMap(n => ['scalar', 'sequence', 'mapping'].map(kind => new yaml.Type('!' + n, { kind, construct: (d) => d })))) });
    expect(t.Parameters.InternalIps.Default).toBe('none');
    expect(t.Globals.Function.Environment.Variables.INTERNAL_IPS).toBe('InternalIps');
    expect(text).not.toMatch(/INTERNAL_IPS:\s*['"]?\d/);
  });
});

describe('the deploy passes the repository variable', () => {
  const wf = fs.readFileSync(path.join(ROOT, '.github/workflows/deploy.yml'), 'utf8');
  test('INTERNAL_IPS is read from a repository variable (not a secret, not committed), cleaned, and sent as InternalIps', () => {
    expect(wf).toMatch(/INTERNAL_IPS_VAR: \$\{\{ vars\.INTERNAL_IPS \}\}/);
    expect(wf).toMatch(/\^\[0-9A-Fa-f:\.,\]\*\$/);
    expect(wf).toMatch(/OVERRIDES\+=\("InternalIps=\$\{IPS:-none\}"\)/);
  });
});
