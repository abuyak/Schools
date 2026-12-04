/**
 * How a feature flag gets from a GitHub repository variable to the running Lambda: template.yaml, the deploy workflow and the smoke test
 * must agree. These are text checks (they cannot run a deploy), backed by the real SAM CLI parser having been used to choose the format.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

describe('FEATURES: repository variable -> deploy -> Lambda -> smoke test', () => {
  const template = read('template.yaml'), workflow = read('.github/workflows/deploy.yml'), smoke = read('functions/research/__tests__/live/smoke.test.js');

  test('template.yaml has a Features parameter that defaults to "defaults" (never empty: SAM rejects an empty parameter) and feeds the Lambda\'s FEATURES variable', () => {
    expect(template).toMatch(/\n  Features:\n    Type: String\n    Default: defaults\n/);
    expect(template).toMatch(/\n\s+FEATURES: !Ref Features\n/);
  });

  test('the deploy step passes the repository variable as the Features parameter, with whitespace removed and an empty value sent as "defaults"', () => {
    expect(workflow).toMatch(/FEATURES_VAR: \$\{\{ vars\.FEATURES \}\}/);
    expect(workflow).toContain("tr -d '[:space:]'");
    expect(workflow).toContain('OVERRIDES=("Features=${F:-defaults}")');
    expect(workflow).toContain('--parameter-overrides "${OVERRIDES[@]}"');
  });

  test('Trello feedback tickets: three repository SECRETS reach the Lambda as hidden parameters, all three or none, checked for odd characters first', () => {
    for (const n of ['TRELLO_KEY', 'TRELLO_TOKEN', 'TRELLO_LIST_ID']) expect(workflow).toContain(`${n}: \${{ secrets.${n} }}`);
    expect(workflow).toContain('[ -n "$TRELLO_KEY" ] && [ -n "$TRELLO_TOKEN" ] && [ -n "$TRELLO_LIST_ID" ]');
    expect(workflow).toContain('OVERRIDES+=("TrelloKey=$TRELLO_KEY" "TrelloToken=$TRELLO_TOKEN" "TrelloListId=$TRELLO_LIST_ID")');
    expect(workflow.indexOf('^[A-Za-z0-9_-]+$')).toBeLessThan(workflow.indexOf('OVERRIDES+='));
    expect(workflow).not.toMatch(/echo[^\n]*\$TRELLO_(KEY|TOKEN)/);                  // the values are never echoed
    for (const p of ['TrelloKey', 'TrelloToken']) expect(template).toMatch(new RegExp(`${p}:\\n    Type: String\\n    Default: ''\\n    NoEcho: true`));
    expect(template).toMatch(/TrelloListId:\n    Type: String\n    Default: ''/);
    expect(template).toContain('TRELLO_KEY: !Ref TrelloKey');
    expect(template).toContain('TRELLO_TOKEN: !Ref TrelloToken');
    expect(template).toContain('TRELLO_LIST_ID: !Ref TrelloListId');
  });

  test('the variable is checked for odd characters BEFORE it reaches the shell command or SAM', () => {
    expect(workflow).toMatch(/ALLOWED='\^\[A-Za-z0-9_\.:=,;\]\*\$'/);
    expect(workflow.indexOf('ALLOWED=')).toBeLessThan(workflow.indexOf('sam deploy'));
  });

  test('the manual "Run workflow" button on master deploys, so a changed variable can be applied without a code change', () => {
    expect(workflow).toMatch(/workflow_dispatch:/);
    expect(workflow).toContain("github.event_name == 'push' || github.event_name == 'workflow_dispatch'");
  });

  test('the smoke job is given the same variable and checks the live flags against it', () => {
    expect(workflow).toMatch(/FEATURES: \$\{\{ vars\.FEATURES \}\}/);
    expect(smoke).toContain('process.env.FEATURES');
    expect(smoke).toContain('/api/features');
  });
});
