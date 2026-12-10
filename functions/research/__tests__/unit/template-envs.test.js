/**
 * template.yaml builds TWO sites: the real one (EnvName=prod, the default) and the private test site (EnvName=test).
 * Owner's condition (2026-12-10): the real site's resource names stay exactly as they are. This test resolves the template for each
 * environment (conditions and !If evaluated; nothing deployed) and checks both: the real site is unchanged, and the test site is
 * private, password-protected, never indexed, and shares nothing by name with the real one.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const NAMES = ['Ref', 'Sub', 'GetAtt', 'If', 'Equals', 'Not', 'Join', 'Select', 'FindInMap', 'Condition', 'And', 'Or', 'Base64', 'Cidr', 'ImportValue', 'Split', 'Transform'];
const schema = yaml.DEFAULT_SCHEMA.extend(NAMES.flatMap(n => ['scalar', 'sequence', 'mapping'].map(kind =>
  new yaml.Type('!' + n, { kind, construct: (d) => (n === 'Ref' || n === 'Condition' ? { [n]: d } : { ['Fn::' + n]: d }) }))));
const load = (f) => yaml.load(fs.readFileSync(path.join(ROOT, f), 'utf8'), { schema });
const template = load('template.yaml');

const NOVALUE = Symbol('novalue');
/** Evaluates !If against IsTest and drops AWS::NoValue, the way CloudFormation does for this template. */
function resolve(node, isTest) {
  if (Array.isArray(node)) return node.map(x => resolve(x, isTest)).filter(x => x !== NOVALUE);
  if (node && typeof node === 'object') {
    if ('Fn::If' in node) { const [cond, a, b] = node['Fn::If']; expect(cond).toBe('IsTest'); return resolve(isTest ? a : b, isTest); }
    if (node.Ref === 'AWS::NoValue') return NOVALUE;
    const out = {};
    for (const [k, v] of Object.entries(node)) { const r = resolve(v, isTest); if (r !== NOVALUE) out[k] = r; }
    return out;
  }
  return node;
}
function stack(isTest) {
  const resources = {}, outputs = {};
  for (const [id, r] of Object.entries(template.Resources)) {
    if (r.Condition === 'IsTest' && !isTest) continue;
    resources[id] = resolve(r, isTest);
  }
  for (const [id, o] of Object.entries(template.Outputs)) {
    if (o.Condition === 'IsTest' && !isTest) continue;
    outputs[id] = resolve(o, isTest);
  }
  return { resources, outputs };
}
const prod = stack(false), testSite = stack(true);
const text = (x) => JSON.stringify(x);

describe('the real site (EnvName=prod, the default) is unchanged', () => {
  test('the template defaults to prod, and only prod and test are allowed', () => {
    expect(template.Parameters.EnvName.Default).toBe('prod');
    expect(template.Parameters.EnvName.AllowedValues).toEqual(['prod', 'test']);
  });
  test('exactly the resources it had before the test site existed (no more, none renamed)', () => {
    expect(Object.keys(prod.resources).sort()).toEqual(['AnalyticsDashboard', 'HealthFunction', 'RateLimitTable', 'ResearchFunction', 'SecurityHeadersPolicy']);
  });
  test('the names that identify them are exactly as before', () => {
    expect(prod.resources.SecurityHeadersPolicy.Properties.ResponseHeadersPolicyConfig.Name).toBe('schoolscanner-security-headers');
    expect(prod.resources.AnalyticsDashboard.Properties.DashboardName).toBe('schoolscanner');
  });
  test('the headers policy carries the same custom headers as before, and no robots header', () => {
    const items = prod.resources.SecurityHeadersPolicy.Properties.ResponseHeadersPolicyConfig.CustomHeadersConfig.Items.map(i => i.Header);
    expect(items).toEqual(['Permissions-Policy', 'Cross-Origin-Opener-Policy']);
  });
  test('the API allows exactly the three real origins, in the same order', () => {
    expect(prod.resources.ResearchFunction.Properties.FunctionUrlConfig.Cors.AllowOrigins).toEqual([
      'https://d3jaoys6w4aver.cloudfront.net', 'https://schoolscanner.co.uk', 'https://www.schoolscanner.co.uk',
    ]);
  });
  test('its outputs are the old three plus the API address; none of the test outputs; nothing mentions the test site', () => {
    expect(Object.keys(prod.outputs).sort()).toEqual(['DashboardUrl', 'HealthUrl', 'ResearchUrl', 'SecurityHeadersPolicyId']);
    expect(text(prod.resources)).not.toMatch(/Test(Bucket|Distribution|AuthFunction|OriginAccessControl)/);
    expect(prod.outputs.DashboardUrl.Value['Fn::Sub'][1].Name).toBe('schoolscanner');
  });
});

describe('the test site (EnvName=test)', () => {
  const policy = testSite.resources.SecurityHeadersPolicy.Properties.ResponseHeadersPolicyConfig;

  test('adds only resources named Test..., each conditional on IsTest (so none can ever appear in the real stack)', () => {
    const extra = Object.keys(testSite.resources).filter(id => !(id in prod.resources)).sort();
    expect(extra).toEqual(['TestAuthFunction', 'TestBucket', 'TestBucketPolicy', 'TestDistribution', 'TestOriginAccessControl']);
    for (const id of extra) expect(template.Resources[id].Condition).toBe('IsTest');
  });
  test('shares no resource name with the real site (the headers policy and the dashboard are named after the stack)', () => {
    expect(policy.Name).toEqual({ 'Fn::Sub': '${AWS::StackName}-security-headers' });
    expect(testSite.resources.AnalyticsDashboard.Properties.DashboardName).toEqual({ Ref: 'AWS::StackName' });
    expect(text(testSite.resources)).not.toContain('"schoolscanner-security-headers"');
    expect(testSite.resources.TestOriginAccessControl.Properties.OriginAccessControlConfig.Name).toEqual({ 'Fn::Sub': '${AWS::StackName}-oac' });
    expect(testSite.resources.TestAuthFunction.Properties.Name).toEqual({ 'Fn::Sub': '${AWS::StackName}-auth' });
  });
  test('every response carries X-Robots-Tag: noindex, nofollow', () => {
    expect(policy.CustomHeadersConfig.Items).toContainEqual({ Header: 'X-Robots-Tag', Value: 'noindex, nofollow', Override: true });
  });
  test('the API allows only the test site\'s own address, never the real origins', () => {
    const origins = testSite.resources.ResearchFunction.Properties.FunctionUrlConfig.Cors.AllowOrigins;
    expect(origins).toEqual([{ 'Fn::Sub': 'https://${TestDistribution.DomainName}' }]);
  });
  test('the bucket is private: every public-access block is on, and only this distribution may read it', () => {
    expect(testSite.resources.TestBucket.Properties.PublicAccessBlockConfiguration).toEqual({ BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true });
    const st = testSite.resources.TestBucketPolicy.Properties.PolicyDocument.Statement;
    expect(st).toHaveLength(1);
    expect(st[0].Principal).toEqual({ Service: 'cloudfront.amazonaws.com' });
    expect(st[0].Action).toBe('s3:GetObject');
    expect(st[0].Condition.StringEquals['AWS:SourceArn']).toEqual({ 'Fn::Sub': 'arn:aws:cloudfront::${AWS::AccountId}:distribution/${TestDistribution}' });
    expect(text(st)).not.toContain('"*"');
  });
  test('the distribution reads the bucket through origin access control, redirects to https, allows GET/HEAD only, uses the headers policy and the password function, and does not cache', () => {
    const cfg = testSite.resources.TestDistribution.Properties.DistributionConfig;
    expect(cfg.Origins[0].OriginAccessControlId).toEqual({ 'Fn::GetAtt': 'TestOriginAccessControl.Id' });
    expect(cfg.Origins[0].S3OriginConfig).toEqual({ OriginAccessIdentity: '' });
    const b = cfg.DefaultCacheBehavior;
    expect(b.ViewerProtocolPolicy).toBe('redirect-to-https');
    expect(b.AllowedMethods).toEqual(['GET', 'HEAD']);
    expect(b.ResponseHeadersPolicyId).toEqual({ Ref: 'SecurityHeadersPolicy' });
    expect(b.CachePolicyId).toBe('4135ea2d-6df8-44a3-9df3-4b5a84be39ad');
    expect(b.FunctionAssociations).toEqual([{ EventType: 'viewer-request', FunctionARN: { 'Fn::GetAtt': 'TestAuthFunction.FunctionARN' } }]);
    expect(cfg.DefaultRootObject).toBe('index.html');
  });
  test('outputs: the site address, bucket, distribution and the API address (deploy-test.yml reads them)', () => {
    for (const o of ['TestSiteUrl', 'TestBucketName', 'TestDistributionId', 'ResearchUrl']) expect(testSite.outputs[o]).toBeDefined();
    for (const o of ['TestSiteUrl', 'TestBucketName', 'TestDistributionId']) expect(template.Outputs[o].Condition).toBe('IsTest');
  });
  test('a deploy without a password is refused by a template rule, and the parameter cannot hold anything but base64 characters', () => {
    const rule = template.Rules.TestSiteNeedsAPassword;
    expect(rule.RuleCondition).toEqual({ 'Fn::Equals': [{ Ref: 'EnvName' }, 'test'] });
    expect(text(rule.Assertions)).toContain('TestAuthB64');
    expect(template.Parameters.TestAuthB64.NoEcho).toBe(true);
    expect(template.Parameters.TestAuthB64.AllowedPattern).toBe('^[A-Za-z0-9+/]*$');
  });
});

describe('the password box (CloudFront function, run for real with a known password)', () => {
  const code = template.Resources.TestAuthFunction.Properties.FunctionCode['Fn::Sub'];
  const b64 = (s) => Buffer.from(s).toString('base64').replace(/=+$/, '');
  const handlerFor = (authB64) => new Function(`${code.replace('${TestAuthB64}', authB64)}\nreturn handler;`)();
  const req = (authorization) => ({ request: { uri: '/', headers: authorization === undefined ? {} : { authorization: { value: authorization } } } });
  const h = handlerFor(b64('test:correct horse battery'));

  test('no login: 401 with a Basic challenge, not stored, not indexed', () => {
    const r = h(req());
    expect(r.statusCode).toBe(401);
    expect(r.headers['www-authenticate'].value).toMatch(/^Basic realm="/);
    expect(r.headers['cache-control'].value).toBe('no-store');
    expect(r.headers['x-robots-tag'].value).toBe('noindex, nofollow');
  });
  test('the right password lets the request through unchanged (with or without the = padding)', () => {
    const exact = Buffer.from('test:correct horse battery').toString('base64');
    for (const given of [exact, exact.replace(/=+$/, '')]) {
      const e = req(`Basic ${given}`);
      expect(h(e)).toBe(e.request);
    }
  });
  test.each([
    ['a wrong password', `Basic ${b64('test:wrong')}`],
    ['the right password for a different user', `Basic ${b64('admin:correct horse battery')}`],
    ['the right credentials with a different scheme', `Bearer ${b64('test:correct horse battery')}`],
    ['an empty Basic header', 'Basic '],
    ['nothing after the scheme', 'Basic'],
    ['the password with a trailing character', `Basic ${b64('test:correct horse battery')}x`],
  ])('%s: 401', (_n, header) => expect(h(req(header)).statusCode).toBe(401));

  test('a test site deployed with NO password (empty parameter) lets nobody in, not even an empty Basic header', () => {
    const open = handlerFor('');
    for (const header of ['Basic ', 'Basic', `Basic ${b64('test:')}`, undefined]) expect(open(req(header)).statusCode).toBe(401);
  });
});
