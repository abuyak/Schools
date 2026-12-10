# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development rules

**Don't break the build:**
- Run `npm test` in `functions/research` before every deploy. Never ship failing tests.
- Verify with `curl` against the Lambda URL after deploy.

**Don't repeat yourself:**
- If you're writing the same logic in two places, extract a shared function at module level.
- Before adding a new helper, check if one already exists in the file.

**Commit often:**
- Commit working changes at least every few hours. Don't let uncommitted fixes pile up — a single bad revert can wipe everything.

**Merging (user's standing decision, 2026-12-04):**
- Claude merges a PR itself once CI is green on its current head and it is mergeable, then watches the deploy, checks the live site and reports what happened. The user does not have to type "merge".
- Claude stops and asks first, as a one-click question (not a typed command), if CI is red or a check was skipped, or the change touches secrets, deploy settings (`template.yaml`, `.github/workflows/deploy.yml`) or production data.
- Decisions for the user are asked as clickable questions. After each change Claude explains in plain language what was done and updates `PROJECT_LOG.md`.

**Delivery backlog (user's standing decision, 2026-12-04):**
- Every request the user makes in a session is logged as a card on the Trello delivery board (`docs/delivery-board.md` has the link, lane and label ids and the workflow), for traceability: a card per request, quoting the user's words, moved to Done only when deployed and checked live, with PR links on it.
- Lanes: Backlog (the one intake lane), Waiting on you (needs the owner), In progress, In review, Done, Parked / won't do. **Backlog order is the priority: higher = closer to delivery.** Pick the next piece of work from the top, and place new cards by priority.
- Technical debt goes on that board too (label Tech debt). `TECH_DEBT.md` is history: do not add new items to it.
- The delivery board is separate from the visitor-feedback board. Never mix them.
- A delivery card raised from a visitor-feedback ticket is linked both ways: attach the feedback card's address to the delivery card and the delivery card's address to the feedback card (user's standing decision, 2026-12-04).

**Keep the project log current:**
- Append an entry to `PROJECT_LOG.md` after each working session or change set: date, what changed, why, commit hashes.

**Feature flags (`functions/research/features.js`):**
- Anything switchable is a feature in the registry (a branch is a feature; sections and lookups sit under their branch). Gate the WORK, not just the output: a feature that is off must not fetch, call the model or draw anything.
- **Gate the prompt and the tools too, or the model still spends tokens on it.** Wrap prompt text that belongs to a feature in `<!-- if:<id> -->…<!-- /if:<id> -->` (and `<!-- if:!<id> -->` for what to say when it is off); `applyPromptFeatures()` removes the dropped blocks before the request is sent. A feature that needs the web-search tool must leave the tool out of the request when off. The off test must assert the payload no longer contains it (the harness records `modelPayloads`).
- Adding one needs an `on` and an `off` test, tagged `[flag <id> on]` / `[flag <id> off]` (or `flagTest('<id>', 'on'|'off', ...)`); `unit/feature-coverage.test.js` fails without both, and fails if `web/feature-defaults.js` differs from the registry.
- Flip one (format `branch.4:off,platform.paywall:on`): LASTING = set the GitHub repository variable `FEATURES`, then Actions > Test and Deploy > Run workflow on master (CI passes it to `sam deploy` as the `Features` parameter); AT ONCE = edit the Lambda env var `FEATURES` in the console, which the next deploy overwrites with the variable.

**Coverage ledger (`docs/coverage/ees-ledger.json`):**
- Every figure the DfE publishes for a reference school must be shown, recorded as `excluded` (with a reason) or recorded as `undecided` (a known gap). `unit/ees-coverage.test.js` fails on a NEW gap (unmapped data nobody has looked at) and on a stale entry (now shown: remove it), so the backlog only shrinks. A column the page already shows, in the KS5 A-level cohort, may never be `undecided`.
- To connect a missing figure add it to `KS5_OVERLAY` in `ees-school.js` (the generated `sources/ees-school-map.json` is a whitelist that drops anything it cannot prove); the old-CSV parity tests check it. Then `node scripts/build-coverage-ledger.mjs` and decide any gaps left.
- Production logs `ees_unshown` per data set (counts and top families, never values); the daily contract job fails when the DfE adds an indicator the map does not know.

**Keep it simple:**
- govuk.js is large. Make surgical edits; don't rewrite functions unless necessary.
- Prompt files are short — edit directly.

## Project overview

School Scanner is a mobile-first web app that answers UK school-choice questions across four decision paths: evaluate a school, compare schools, check an area, and plan admissions backup routes. It pre-fetches UK government school data (Ofsted, DfE performance, GIAS, financial benchmarking, census) and then calls an OpenAI-compatible API (Responses API with web search tool) to produce structured, cited answers.

## Commands

**Local server:**
```powershell
powershell -ExecutionPolicy Bypass -File .\server\Start-SchoolScanner.ps1 -Port 8080
```

**Lambda (research function) tests — Jest (Node.js):**
```bash
cd functions/research
npm test                                    # OFFLINE: unit + component + acceptance (what CI runs, ~44 s)
npm run test:unit | test:component | test:acceptance   # one layer
npm run test:browser                        # real front end in Chromium (needs `npx playwright install chromium`); CI gates deploy on it
npm run test:contract                       # LIVE upstream contract tests (every government source) — needs network
npm run record-cassettes                    # re-record acceptance HTTP (network); review the diff
npm run eval -- <scenario|all>              # on demand: REAL model on frozen data (needs OPENAI_API_KEY)
npm run eval -- <scenario|all> --judge  # plus a judge model scores each model-written section 0-2 per criterion (OPENAI_JUDGE_MODEL; add --dry to check the plumbing free)
npm run test:smoke                          # deployed Lambda smoke tests (needs LAMBDA_URL env var)
```

**Manual CLI test tools:**
```bash
node test-govuk.mjs "Fortismere School"              # test gov.uk data fetching
node test-handler.mjs "Tell me about Redriff..."      # test full pipeline
node test-handler.mjs --branch 2 "Reigate vs..."      # test specific branch
```

**Deploy:**
```bash
sam build && sam deploy --no-confirm-changeset  # Lambda only
./deploy.ps1                                     # Lambda + S3 + CloudFront
```

**Test site** (a private copy for trying a branch, behind a password; `docs/test-environment.md`): GitHub > Actions > Deploy test site > Run workflow, from master, with the branch in `ref` (and e.g. `platform.paywall:on` in `features`). It never touches the real stack, bucket or distribution.

**Data maintenance:**
```bash
node scripts/build-ethnicity-index.mjs          # rebuild DfE ethnicity index (run annually ~June)
node scripts/build-subject-entries-index.mjs    # rebuild KS4 subject entries lookup (run annually ~April)
node scripts/build-ks5-subject-entries-index.mjs # rebuild KS5 subject entries lookup (run annually ~April)
```

**Encrypted local config:**
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\Set-LocalResearchConfig.ps1 -ApiKey "sk-..." -Model "gpt-5-mini" -ReasoningEffort "low"
```

## Architecture

### One implementation: the Lambda

- **Production Lambda** (`functions/research/`): Node.js 22, handler at `index.js` → `handler`. Called via Lambda Function URL (no API Gateway for the research endpoint). The health endpoint uses API Gateway. Deployed with SAM to S3 + CloudFront.
- The PowerShell dev server (`server/`) and its Pester tests are **retired and unused** (Pester removed 2026-11-30; `server/` and `deploy.ps1` are pending cleanup). Do not extend them.
- Architecture, the nine test seams and what to mock / run for real / eval: `docs/architecture.html`. Keep it in step with the code.

### Research pipeline (branch 1 — the hot path)

Branch 1 uses a **three-part architecture**:

1. **Pre-fetch + Part A** (server-side, deterministic): `govuk.js` fetches structured government data (GIAS, Ofsted, DfE performance, financial benchmarking, census/CrystalRoof, ONS income). Key function: `fetchGovDataForPrompt()` gathers all data per school. `renderPartA()` outputs Part A (Official Record) as a deterministic section — no AI involved.

2. **Call 1 — Quick Take** (AI, cached, no web search): Title + summary + scorecard. Uses only the pre-fetched data block. Cheap, fast, cached.

3. **Call 2 — Parts B+C** (AI, full model + web search): Independent research and community/character sections. Uses the `prompt_branch_1_bc_v1.md` prompt.

Branch 2 also uses two calls (comparison summary, then analysis). Branches 3 and 4 still make one call (full prompt + pre-fetched data + web search); the intended design is two calls for every branch, with a paywall between them (see `docs/architecture.html`).

### Key files

| File | Role |
|---|---|
| `functions/research/index.js` | Lambda handler — validation, prompt loading, OpenAI call, response parsing |
| `functions/research/features.js` | The feature registry: every branch, section, lookup and platform feature (analytics, feedback form, section thumbs, paywall) with a parent and a default; `resolveFeatures()` applies the `FEATURES` env var and an admin-only `_features` override. A feature is on only if its ancestors are. `GET /api/features` tells the page. Page defaults: `web/feature-defaults.js` |
| `functions/research/govuk.js` | All UK government data fetching (~3,300 lines) — GIAS, Ofsted, DfE performance, financial, area/census |
| `functions/research/local-data.js` | Zero-latency bundled data lookups (DfE ethnicity index) |
| `functions/research/police-uk.js` | Branch 3 B2 crime: Police UK street-level API, counts by category, compared with the same count around eight points two miles away; honest about what counts are |
| `functions/research/census-area.js` | B1 area profile: 2021 Census age, qualifications, tenure, cars from Nomis (LSOA), with code, label and sum safety checks |
| `functions/research/area-origin.js` | Branch 3: the one sentence saying which postcode every distance is measured from (the one given, or the one nearest the middle of the area given) |
| `functions/research/stations.js` | Branch 3 B4 connectivity: nearest rail/Underground/DLR/tram stations from a bundled NaPTAN register (`sources/stations-uk.json`, built by `scripts/build-stations-index.mjs`), by walking time. Stations only: no timetables |
| `functions/research/area-schools.js` | Branch 3 area table: candidates within a mile, walking distance, Ofsted + results, fixed bands, rendering |
| `functions/research/.md/` | Branch-specific AI prompts as markdown files |
| `web/app.js` | Single-page frontend — branch selector, markdown renderer, analytics |
| `template.yaml` | AWS SAM template — Lambda, CloudFront security headers, CloudWatch dashboard |

### Data flow

```
Browser question → POST /api/research { branch, question }
  → govuk.js pre-fetches structured data from UK gov APIs
  → AI prompt assembled (branch instructions + pre-fetched data block + output constraints)
  → OpenAI Responses API (web search tool enabled)
  → JSON response parsed, web sources extracted → { title, summary, scorecard, sections[] }
```

### Caching strategy

Local dev server caches Quick Take results in memory by `branch + question`. The Lambda is stateless. No persistent cache in production (by design — answers include live web research).

### Bundled data (deploy-time preprocessing)

Several data sources are pre-processed into JSON lookups bundled with the Lambda, following the pattern: **download official CSV → build script → bundled JSON in `functions/research/sources/` → local import at runtime**. This eliminates HTTP latency and API code-mapping fragility at request time.

| Data | Script | Output | Refresh |
|---|---|---|---|
| DfE ethnicity index | `scripts/build-ethnicity-index.mjs` | `sources/dfe-school-ethnicity.json` | Annual (~June) |
| KS4 subject entries | `scripts/build-subject-entries-index.mjs` | `sources/subject-entries-by-urn.json` | Annual (~April) |
| KS5 subject entries | `scripts/build-ks5-subject-entries-index.mjs` | `sources/ks5-subject-entries-by-urn.json` | Annual (~April) |
| Parent View (TD-006) | `scripts/build-parent-view-index.mjs` | `sources/parent-view-by-urn.json` | Not yet built |
| Ofsted grades (TD-007) | `scripts/build-ofsted-index.mjs` | `sources/ofsted-outcomes-by-urn.json` | Not yet built |
| GIAS school register (TD-008) | `scripts/build-gias-index.mjs` | `sources/gias-schools-by-urn.json` | Not yet built |
| ONS income (TD-002) | `scripts/build-ons-income-lookup.mjs` | `data/ons-income-by-msoa.json` | Not yet built |

National averages are hardcoded in `NATIONAL_AVG` in `govuk.js`, updated annually.

### Reference data & requirements

- **EES CSVs** (`docs/EES/KS4/data/`, `docs/EES/KS5/data/`): Downloaded from [explore-education-statistics.service.gov.uk](https://explore-education-statistics.service.gov.uk). The definitive source for subject names, qualification types, and entry counts. Used by build scripts to produce bundled JSON. The CSV has human-readable labels — always prefer it over the EES API when you need subject/qualification names.
- **Wiremock templates** (`docs/mocks/`): Per-school-type CSV templates showing every DfE variable we handle and its expected LA/England comparator. These freeze the contract — when the DfE changes variable names or the CSV format, diff against these templates.
- **Data source inventory** (`docs/mocks/data-source-inventory.md`): Every external API/data source we hit, what we extract from each, and what's left behind. Read this before adding new data points.
- **AI prompts** (`functions/research/.md/`): Branch-specific prompts as markdown files. The prompt determines which sections the AI produces; the pre-fetched data block determines what evidence it has.
- **Tech debt** (`TECH_DEBT.md`): Tracked compromises with severity, fix plan, and "done when" criteria.

### Configuration resolution order

1. Process/User/Machine environment variables
2. `.local/research-settings.json` + `.local/research-secrets.clixml` (Windows DPAPI encrypted)
3. Built-in defaults (gpt-5-mini, low reasoning, 45s timeout, 1200 max tokens)

### CI/CD

GitHub Actions (`.github/workflows/deploy.yml`): Jest unit tests (Ubuntu) → SAM build/deploy → S3/CloudFront deploy → smoke tests. Only deploys on push to `master`. OIDC auth to AWS.

Annual data refresh reminder opens a GitHub Issue each 1 June to update bundled DfE datasets and national averages.

## Tech debt

See `TECH_DEBT.md` for tracked items. Key themes: several live HTTP data fetches should be pre-processed at deploy time into bundled JSON lookups (ONS income CSV, Ofsted grades, GIAS school register, DfE performance data). No structured logging or CloudWatch alarms on fetch failures.
