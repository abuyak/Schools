# School Scanner — Project Description & Change Log

This file is the living description of the project and the log of what we change.
**Every working session appends an entry to the Change Log** (date, what changed,
why, and commit hashes).

---

## What the project is

School Scanner is a mobile-first web app that answers UK school-choice questions.
A parent asks one question in plain English, and the app researches it and returns
a structured, cited answer — government data where it exists, live web research
where it doesn't.

Four decision paths:

1. **Evaluate a school** — a full profile of one named school (the hot path)
2. **Compare schools** — head-to-head on academics, admissions, character
3. **Check an area** — schools near a postcode plus local context (deprivation,
   income, housing, ethnicity)
4. **Plan admissions backup routes** — a strategy across schools and authorities

The product bet is on **trust**: every claim is backed by a source, official data
is kept separate from AI commentary, and the AI never invents school data.
The business model aims at a freemium flow.

## How it works

```
Browser question → POST /api/research { branch, question }
  → pre-fetch structured data from UK government sources (deterministic)
  → AI prompt assembled (branch instructions + data block + output constraints)
  → OpenAI-compatible Responses API (web search tool enabled)
  → JSON parsed → { title, summary, scorecard, sections[] }
```

**Branch 1** (single school) is a three-part pipeline:

1. **Pre-fetch + Part A** — server-side, deterministic: `govuk.js` gathers GIAS,
   Ofsted, DfE performance, financial benchmarking, census/CrystalRoof and ONS
   income data; `renderPartA()` outputs the Official Record section with no AI.
2. **Call 1 — Quick Take** (cached, cheap model, no web search): title + summary
   + scorecard from the pre-fetched data only.
3. **Call 2 — Parts B+C** (full model + web search): independent research and
   community/character sections.

Branches 2–4 use a single call: full branch prompt + pre-fetched data + web search.

## Architecture

Two parallel server implementations sharing one contract:

- **Local dev server** (`server/`): PowerShell HTTP server (`TcpListener`).
  Modules for HTTP/routing, encrypted config (Windows DPAPI), live retrieval,
  analytics.
- **Production** (`functions/research/`): Node.js 22 Lambda behind a Function URL
  (health endpoint on API Gateway). Frontend is a single page in `web/app.js`.

## Data

Fetched live at request time: GIAS school register, Ofsted reports, DfE
performance tables, school financial benchmarking, census/CrystalRoof area
profiles, ONS income, Land Registry prices.

Bundled at deploy time (download CSV → build script → JSON in
`functions/research/sources/`): DfE ethnicity index, KS4/KS5 subject entries,
GIAS school register (used for Branch 3 proximity search). National averages are
hardcoded in `govuk.js` (`NATIONAL_AVG`), refreshed annually.

## Key files

| File | Role |
|---|---|
| `functions/research/index.js` | Lambda handler — validation, prompt loading, OpenAI call, response parsing |
| `functions/research/govuk.js` | All UK government data fetching (~3,300 lines) |
| `functions/research/local-data.js` | Zero-latency bundled data lookups |
| `functions/research/.md/` | Branch-specific AI prompts (markdown) |
| `functions/research/__tests__/` | Jest tests + live-captured fixtures/snapshots |
| `web/app.js` | Single-page frontend |
| `server/` | PowerShell dev server (same API contract) |
| `template.yaml` | AWS SAM template |
| `docs/requirements/` | Business docs (business case, backlog, architecture notes) |
| `TECH_DEBT.md` | Tracked compromises |

## Testing & deploy

- `npm test` in `functions/research` — Jest. **Note:** a full local run also
  re-captures fixtures live (`capture-fixtures.mjs` runs on import); CI runs a
  subset (`handler|govuk-logging|govuk-fixtures|name-resolution`) to avoid it.
- CI (GitHub Actions): Jest → SAM build/deploy → S3/CloudFront → smoke
  tests, on push to `master`.

## Current focus

**Branch 3 (check an area) v2** — school-first ordering with server-rendered
Part A (school list from the bundled GIAS index, Ofsted grades injected) and
Part B (area profile). Outward-only postcodes (e.g. "SE16") are resolved via
postcodes.io. See the change log below.

---

## Change Log

### 2026-11-30 — Part A performance data repointed to the EES API (incident fix)

**Incident:** after merging PR #58 and deploying, Branch 1 for Caterham School (URN 125427)
came back with A3 "Not retrieved", an empty A4 table and blank age-range/admissions fields.
CloudWatch showed `govuk_manifest … performance:false` with no `govuk_perf_fail`. Root cause:
`compare-school-performance.service.gov.uk/download-school-data` now 301-redirects to
`gov.uk/find-compare-schools-colleges/search`; Node `fetch` followed it, got an HTML page, and
the CSV check discarded it silently. Likely affected **every school** since the redirect began
(after the 2026-10-09 fixture capture).

**Fix:**
- New `ees-school.js`: queries the DfE Explore Education Statistics API (school-level data
  sets, one request per key stage, by URN) and rebuilds the legacy `{L, KS4_25, KS5_25, KS2_25}`
  shape, so renderers/snapshots are unchanged. Identity (`L`) rows are built locally from the
  bundled GIAS index.
- `sources/ees-school-map.json` is generated by `scripts/build-ees-map.mjs`, which keeps a
  mapping only when the new API value equals the old CSV value for every reference school
  (e.g. Caterham Attainment 8 = 17.6 on both). Old CSV parser removed.
- Logging: `govuk_perf_fail`, `govuk_perf_no_data`, `govuk_perf_ok`, `govuk_gias_detail_fail`
  and `govuk_gias_detail_empty` are now always logged. The manifest's `performance` flag now
  means "real exam data present" (local identity rows no longer count).
- Tests: 45 offline tests (`ees-school.test.js`: mapping parity against the 2026-10-09 captures,
  suppression, phase rules) + 15 **live contract tests** (`npm run test:contract`) that check
  each data set still exists/has the same indicator ids, returns data for test schools, and that
  an endpoint redirecting away is a failure. New CI job `contract` runs on every push/PR and
  daily; it does not gate deploys (add it to `deploy.needs` to make it a gate).
  CI's offline Jest subset now also runs `response-pipeline`, `govuk-coverage`, `ees-school`.
- **Known data loss** vs the old CSV is tracked in `TECH_DEBT.md` TD-027 (absence, census/FSM/EAL/SEN,
  some sub-group and prior-year fields). Scalability (live per request) is deferred on purpose.

### 2026-11-30 — pre-merge hygiene (PR #58 into master)

- Retired the Pester tests (`tests/`) and the Windows `test-pester` CI job; the
  `deploy` job now depends on Jest only. Two Pester tests were failing (stale since
  the June frontend/feedback work) and the PowerShell server is no longer used.
  `server/` and `deploy.ps1` are still in the tree, pending a separate cleanup.
- `npm audit fix` (lockfile only): clears 3 high advisories in dev tooling
  (`brace-expansion`, `browserslist`, `js-yaml`) that were failing the CI audit gate.
  Production dependencies had 0 vulnerabilities.
- Deployment history: CI last deployed `master` at `b76e581` on 2026-05-19. This
  branch (71 commits ahead) appears to have been deployed manually since; the exact
  deployed commit is unconfirmed (no version stamp yet).
- Tests: 335/335 offline Jest tests pass on Node 22 (CI runs a 245-test subset).

### 2026-10-09 — session review; log file created

- Created this file (project description + change log convention).
- Added the "keep PROJECT_LOG.md current" rule to `CLAUDE.md`.
- Fixed Branch 3 school-list header: fallback label claimed "within 2 miles"
  while the actual fallback search radius is 0.5 miles — label now says 0.5.
  (`renderPartASchools`, `functions/research/govuk.js:1156`)
- Refreshed the 9 captured fixtures + snapshots from live data (new Ofsted
  ungraded-inspection reports, DfE ABS_25, updated house prices, lat/lon in
  area data). Discovered `capture-fixtures.mjs` re-captures live on import,
  so local `npm test` rewrites the working tree.
- Added `.venv/` to `.gitignore` (Python venv in `functions/research/`).
- Tests: 335/335 CI-equivalent subset green; full run 338/339 (only the
  SAM-dependent `live.test.js` fails — no local server on :3000).
- Commits: `24c0ecef` label fix · `b7cd905a` fixture refresh · `ab7967f4`
  gitignore chore.

Open items: guard `capture-fixtures.mjs` against running under Jest · unit test
for the `renderPartASchools` labels · untracked `docs/requirements/` business
docs and stray `tests/async_test.txt`.

### 2026-10-09 — recent history before this log (Branch 3 v2 arc)

- `3ff5b8b4` simplify Branch 3 postcode resolution + fix syntax error
- `c4dd4a45` exact outward-code matching (SE16 no longer matches SE1)
- `7b5d36eb` tighten Branch 3 radius from 2mi to 1.5mi
- `405f8cdb` server-rendered A2 with ALL schools, no AI curation
- `b140c739` TD-026: inject Ofsted grades into Branch 3 school list
- `b18c6643` TD-008 done: bundled GIAS index + Branch 3 proximity search
- `6cf80fb2` Branch 3 v2: school-first ordering + server-rendered Part B
- `d42d1b4a` Branch 3 wiremock v1 + backup current prompt
