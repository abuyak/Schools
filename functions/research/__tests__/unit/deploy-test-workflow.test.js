/**
 * .github/workflows/deploy-test.yml deploys any branch to the private TEST site. Owner's condition (2026-12-10): the real site is never touched.
 * The workflow is read as data here (nothing runs): it may only name the test stack, its own outputs and the test bucket, never the real
 * stack, bucket or distribution, and it must refuse to run without a password.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const raw = fs.readFileSync(path.join(ROOT, '.github/workflows/deploy-test.yml'), 'utf8');
const wf = yaml.load(raw);
const real = fs.readFileSync(path.join(ROOT, '.github/workflows/deploy.yml'), 'utf8');
const job = wf.jobs['deploy-test'];
const steps = job.steps.map(s => `${s.name ?? ''}\n${s.run ?? ''}`).join('\n');

describe('deploy-test.yml', () => {
  test('is run by hand only, with a branch (ref) and optional feature flags as its inputs', () => {
    expect(Object.keys(wf.on)).toEqual(['workflow_dispatch']);
    expect(wf.on.workflow_dispatch.inputs.ref.required).toBe(true);
    expect(Object.keys(wf.on.workflow_dispatch.inputs).sort()).toEqual(['features', 'ref']);
  });
  test('runs only from master (the AWS login trusts master), and checks out the typed ref', () => {
    expect(job.if).toBe("github.ref == 'refs/heads/master'");
    const checkout = job.steps.find(s => /actions\/checkout/.test(s.uses ?? ''));
    expect(checkout.with.ref).toBe('${{ inputs.ref }}');
  });
  test('deploys the stack schoolscanner-test with EnvName=test, never the real stack name', () => {
    expect(wf.env.TEST_STACK).toBe('schoolscanner-test');
    expect(steps).toContain('--stack-name "$TEST_STACK"');
    expect(steps).toContain('"EnvName=test"');
    expect(raw).not.toMatch(/--stack-name\s+["']?schoolscanner["']?(\s|$)/);        // the real stack is "schoolscanner"
  });
  test('never names the real bucket, distribution or stack, and syncs (with --delete) only into the test bucket from the stack output', () => {
    expect(raw).not.toContain('school-scanner-web');
    expect(raw).not.toContain('E2NZ0O827VD30U');
    const syncs = raw.split('\n').filter(l => /aws s3 sync/.test(l));
    expect(syncs).toHaveLength(1);
    expect(syncs[0]).toContain('"s3://$TEST_BUCKET"');
    expect(raw).toMatch(/TEST_BUCKET="\$\(out TestBucketName\)"/);
  });
  test('refuses to run without a password of at least 12 characters, and masks the login value', () => {
    expect(steps).toMatch(/\$\{#TEST_SITE_PASSWORD\}" -lt 12/);
    expect(raw).toContain('secrets.TEST_SITE_PASSWORD');
    expect(raw).toContain('::add-mask::$AUTH_B64');
    expect(raw).toContain("tr -d '='");                  // the login box compares without the base64 padding
  });
  test('the branch name and feature flags reach scripts as environment variables, never pasted into the script text', () => {
    const scripts = job.steps.map(s => s.run ?? '').join('\n');
    expect(scripts).not.toContain('${{');
    expect(scripts).toContain('$REF_INPUT');
  });
  test('writes the test copy\'s own config.js (test backend, env test), disallows robots and drops the sitemap', () => {
    expect(steps).toContain('window.SS_CONFIG = { api: "%s", env: "test" };');
    expect(steps).toContain('Disallow: /');
    expect(steps).toContain('rm -f test-web/sitemap.xml');
    expect(steps).toContain('> test-web/config.js');
  });
  test('passes no Trello values (no feedback cards from the test site) and gives it its own, smaller limits', () => {
    expect(raw).not.toMatch(/TRELLO/);
    expect(steps).toContain('"RateLimitPerVisitor=30" "RateLimitPerDay=100"');
  });
  test('ends by checking that the test site asks for a password (401)', () => {
    expect(steps).toContain('"$CODE" != "401"');
  });
  test('uses the same AWS role secret and OIDC login as the real deploy', () => {
    expect(raw).toContain('role-to-assume: ${{ secrets.AWS_DEPLOY_ROLE_ARN }}');
    expect(real).toContain('role-to-assume: ${{ secrets.AWS_DEPLOY_ROLE_ARN }}');
    expect(wf.permissions['id-token']).toBe('write');
    expect(wf.concurrency).toEqual({ group: 'deploy-test', 'cancel-in-progress': false });
  });
});
