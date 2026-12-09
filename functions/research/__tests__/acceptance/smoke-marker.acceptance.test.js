/**
 * ACCEPTANCE: the post-deploy live tests mark their own traffic (`_smoke: true` with the admin key) so the analytics can leave it out.
 * Owner, 2026-12-09: the "Tell me about Eton College in one sentence" smoke test showed up in "Recent questions" as if a visitor had asked it.
 * The marker is honoured only with the admin key: a visitor cannot use it to hide a question.
 */
import { runScenario } from '../support/run-scenario.js';

const SLOW = 120_000;
const ADMIN = { ADMIN_KEY: 'test-admin-key' };
const researchLines = (r) => r.logs.filter(l => l.event === 'research_request');

describe('smoke marker in the log lines', () => {
  test('admin key + _smoke: every research log line carries smoke: true', async () => {
    const r = await runScenario('b3-se16-area', { env: ADMIN, bodyExtras: { _adminKey: 'test-admin-key', _smoke: true } });
    expect(r.body.status).toBe('completed');
    const lines = researchLines(r);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l.smoke).toBe(true);
  }, SLOW);

  test('admin key without _smoke, or _smoke without the admin key (or with a wrong one): never marked', async () => {
    for (const extras of [{ _adminKey: 'test-admin-key' }, { _smoke: true }, { _adminKey: 'wrong', _smoke: true }]) {
      const r = await runScenario('b3-se16-area', { env: ADMIN, bodyExtras: extras });
      const lines = researchLines(r);
      expect(lines.length).toBeGreaterThan(0);
      for (const l of lines) expect('smoke' in l).toBe(false);
    }
  }, SLOW);

  test('the marker does not leak into the next request (a warm Lambda instance is reused)', async () => {
    await runScenario('b3-se16-area', { env: ADMIN, bodyExtras: { _adminKey: 'test-admin-key', _smoke: true } });
    const next = await runScenario('b3-se16-area', { env: ADMIN });
    for (const l of researchLines(next)) expect('smoke' in l).toBe(false);
  }, SLOW);
});
