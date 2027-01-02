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

**One implementation: the AWS Lambda.** (`functions/research/`): Node.js 22 behind a
Function URL, health endpoint on API Gateway, frontend a single page in `web/app.js`,
deployed with AWS SAM (stack `schoolscanner`, eu-west-2) to S3 + CloudFront.

The PowerShell dev server (`server/`, `deploy.ps1`) is **retired and unused** — the owner
confirmed they deployed via SAM all along. The Pester tests were removed on 2026-11-30;
`server/` and `deploy.ps1` are still in the tree pending a cleanup (note `deploy.ps1`
runs `sam deploy` without `sam build`).

## Data

Fetched live at request time: GIAS school register, Ofsted reports, **DfE school-level
performance via the Explore Education Statistics (EES) API** (since 2026-11-30; the old
compare-school-performance CSV was retired — see `ees-school.js`, TECH_DEBT TD-027),
school financial benchmarking, census/CrystalRoof area profiles, ONS income, Land
Registry prices.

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
| `docs/architecture.html` | Architecture + test-seam map (standalone page; update it in the same PR as any change to branches, model calls or data flow) |

## Testing & deploy

- `npm test` in `functions/research` — Jest. **Note:** a full local run also picks up
  `capture-fixtures.mjs` (Jest treats `.mjs` under `__tests__/` as a test) and re-captures
  fixtures live; CI therefore runs an explicit subset
  (`handler|govuk-logging|govuk-fixtures|name-resolution|response-pipeline|govuk-coverage|ees-school`,
  380 tests). Moving the script out of `__tests__/` is an open item.
- `npm run record-cassettes` — re-record the acceptance scenarios' government HTTP (network; reviews the diff).
- `npm run eval -- <scenario|all>` — on-demand: the REAL model on the frozen cassettes, with structure / header / grounding
  checks (needs `OPENAI_API_KEY`; `--dry` checks the plumbing). Never in CI.
- `npm run test:contract` — **live** upstream contract tests (EES API data sets, indicator ids,
  data returned for test schools, GIAS details; a redirect counts as failure). Excluded from
  plain `npm test`. CI job `contract` runs on every push/PR and daily; it does not gate deploys.
- `npm run test:smoke` — real call to the deployed Lambda (costs a few cents).
- **Deploy path:** push/merge to `master` → CI: Jest → SAM build/deploy → S3/CloudFront →
  smoke. Every push to `master` deploys, **except** pushes that only touch `README.md`, `CLAUDE.md`,
  `PROJECT_LOG.md`, `TECH_DEBT.md`, `KANBAN.md` or `docs/**` (`paths-ignore`; the prompt files in
  `functions/research/.md/` are deliberately NOT ignored — the Lambda reads them at runtime). Manual `sam build &&
  sam deploy` / `deploy.ps1` is possible but leaves no trace in git or GitHub — record any
  manual deploy in the Deployment history table below.
- Node `fetch` ignores `HTTPS_PROXY`; behind a proxy (e.g. cloud sandboxes) run with
  `NODE_USE_ENV_PROXY=1`. Not needed in CI or the Lambda.

## Current focus

1. **Verify the 2026-11-30 deploy** (spot-checks of Caterham, a state secondary, a primary,
   Branch 2) and finish the Part A data repoint: map the pupil census (A4: FSM/EAL/SEN) and
   decide on absence — see TECH_DEBT TD-027.
2. **Test pyramid** (agreed plan, not started): acceptance (end-to-end per branch with
   recorded gov HTTP + a scripted fake model), component (wiremock-spec compliance; evals —
   **on demand only**, not scheduled), contract (gov endpoints — started; model-response
   shapes), unit. First steps: move `capture-fixtures.mjs` out of `__tests__/`, build the
   record/replay harness.
3. **Branch 3 (check an area) v2** — school-first ordering with server-rendered Part A
   (school list from the bundled GIAS index, Ofsted grades injected) and Part B (area
   profile); Part B Police UK / transport / rental data (TD-023/024/025) still open.
4. Repo hygiene: `main` (stale, data files only) vs `master`; delete merged branches;
   retire `server/` + `deploy.ps1`; add a version stamp (git SHA in `/health` and footer).

## Deployment history

Reconstructed from GitHub Actions runs; manual deploys cannot be seen from git and are
inferred from behaviour. **Add a row for every deploy.**

| When (UTC) | How | What | Result |
|---|---|---|---|
| 2026-05-06 | CI | `master` (series ending `83cfa52`) | success |
| 2026-05-19 08:25 | CI | `master` `b76e581` (after three red runs that morning) | success |
| 2026-05-19 → 2026-11-30 | manual (inferred, unconfirmed) | a newer branch (Branch 3 was live and the feedback widget existed, neither of which was on `master`) | unknown commit |
| 2026-11-30 (PR #58) | CI | `master` `3ba1d2a` — wiremock branch (71 commits) + audit fix + Pester retired. First CI deploy since 2026-05-19; the AWS OIDC role was still valid. Run 46528218778 | success |
| 2026-11-30 23:36–23:38 (PR #59) | CI | `master` `2f647e2` — EES API repoint + contract tests. Run 46538035940 | Jest, contract, deploy: success; smoke: success |
| 2026-12-01 00:12 (PR #60) | CI | `master` `52122b1` — Branch 1 text-format + KS4 LA fixes, Branch 2 phase dividers + KS5 sections. Run 46543291282 | success (Jest, contract, deploy, smoke) |
| 2026-12-01 (PRs #63–#68) | CI | Branch 3 rebuild, crime, census: `7c9914a` … `413acb1`, each deployed green | success |
| 2026-12-01 22:17 (PR #69) | CI | `master` `899d46c` — B4 stations, header layout, C1 chips, B3 counts, server-written C4. Run 46758063371; live curl OK | success |
| 2026-12-01 22:5x (PR #70) | CI | `master` `fd8fb55` — origin note, crime vs nearby areas, shorter bands text. Run 46770243371; live curl OK (32 s) | success |
| 2026-12-02 (PR #71) | CI | `master` `64fb586` — walking router calls take turns and retry after a pause. Run 46832370836. Live check did NOT confirm the fix (see log) | success |
| 2026-12-02 (PR #72) | CI | `master` `865dc9f` — the walking-failure reason in the fallback note, and "approximate centre of <area>" labels. Run 46853977653 green incl. smoke. Rollback point for the feature-flag refactor | success |
| 2026-12-02 (PR #73) | CI | `master` `8f1bdea` — feature flags phase 1 + the `FEATURES` repository variable passed to `sam deploy`. Run 46862285260 green incl. smoke (live flags checked against defaults + variable). First deploy to use the new parameter step | success |
| 2026-12-02 (PR #74) | CI | `master` `dc8f8e0` — router calls keep a 1.2 s gap and retry 429 after Retry-After. Run 46867817326 green incl. smoke. Live check did NOT fix the fallback (see log) | success |
| 2026-12-02 (PR #75) | CI | `master` `756044a` — ONE walking-route request per search (schools and stations together), 14 s timeout, timeouts not retried. Run 46871745073 | see the entry below |
| 2026-12-02 (PR #76) | CI | `master` `a66e5d7` — layout repairs: A3 Child fit, A4 Weaknesses, Branch 1 C1/C2, Branch 3 B1 header. Run 46880111939 green incl. smoke; live check OK |  success |
| 2026-12-02 (PR #77) | CI | `master` `83cbfb9` — `branch.3.web_admissions` feature flag (off by default). Run 46885776808 green incl. smoke; live check OK: flag false, Branch 3 call 21.9 s, C4 says web research switched off |  success |
| 2026-12-02 (PR #78) | CI | `master` `09dcab7` — Branch 1 fixes from the Reigate Grammar cross-check (KS5 overlay, ISI text, A1, A7, boarding). Run 46913680183 green incl. smoke; live check on Reigate Grammar: all six points verified in two of three runs, one run had a model heading glitch (guard added below) | success |
| 2026-12-02 (PR #79) | CI | `master` `581408f` — Branch 2 fixes, Parts B/C guard, coverage ledger v1. Run 46931273823 green incl. deploy and smoke; live Caterham vs UCS: one `A3. Not published` line, A3.12 filled for both, 30% in A3.14, no FSM claim, A4 shows pupils on roll | success |
| 2026-12-02 (PR #80) | CI | `master` `fe27cca` — Branch 1 phase dividers match Branch 2. Run 46964098887: tests and deploy green; smoke failed once (`status: partial` for the Eton one-sentence question; three live repeats were `completed`; cause not confirmed, no Lambda log access from the session), passed on the one allowed re-run. Live Caterham Branch 1: both phase bars present, no bold Key Stage lines | success (smoke re-run) |

---

## Change Log

### 2026-12-02 (later 8) — coverage ledger, version 1 (DfE school data sets)

Owner's question: "how can we avoid having data and not rendering it? We need a scalable unified solution, not plug the gaps." Approved ("yes for all").
- **The ledger** (`docs/coverage/ees-ledger.json`): for KS2, KS4 and KS5, every figure the DfE publishes for the nine reference schools (current period, suppressed values excluded) that the map cannot reach, as families (indicator column plus filter combination). Each is `excluded` with a reason, or `undecided`. `eesCoverage()` in `ees-school.js` is the one place that computes it (used by the test, the generator and the production log). Reachable today: KS2 79%, KS4 23%, KS5 43%.
- **Enforced:** `unit/ees-coverage.test.js` fails on a NEW gap, on a stale entry (now shown: remove it, so the backlog only shrinks), on an excluded entry without a reason, and on any "undecided" in the headline KS5 A-level cohort of a column the page already shows. A test also pins that A-level progress, both grades, best-3 points and retention are reachable.
- **Production:** every Branch 1 and 2 request logs `ees_unshown` per data set (published, reachable, unreached, top families: counts only). **Daily:** the contract job fails if the DfE adds an indicator the map does not know (checked: none today).
- **It found real gaps on its first run**, in columns the page already shows: disadvantaged A-level value added and grade (the "A-level value-added — disadvantaged" table could not fill) and A-level retention (the "% retained to end of course" row). All three connected in `KS5_OVERLAY` and verified against the old official CSV by the existing parity tests (one decimal-place difference caught and removed). Nine more A-level families triaged as decisions with reasons (counts behind figures we show; a count that is a different measure; a disadvantaged retention row the page has no place for).
- **Not built, recorded as TD-035:** variables that are mapped but never rendered (needs the renderer instrumented; text search gives false positives); the same ledger for the school register (the `Boarders` miss), ISI text, Nomis, IMD and Police UK; older years. The backlog: KS2 15, KS4 448, KS5 75 undecided families to triage.
- Tests: 1002 offline (31 suites) + 67 browser. Commits: this change, after the Branch 2 / guard commit on PR #79.

### 2026-12-02 (later 7) — Branch 2 fixes, a guard for missing Parts B and C

Owner's Branch 2 points (from a Caterham vs UCS paste) and "yes for all" on three proposals.
- **Empty A3 tables: one line, not three entries.** A3.12, A3.13 and A3.15 drew as empty entries between real tables. The real tables keep their numbers; every missing one is named in a single line after the last, `A3. Not published for these schools` (one italic line; says Progress 8 and post-16 destinations are not published for independent schools only when that is the reason). The phase divider moves to the first table that exists. The wiremock spec (`docs/mocks/output-wiremock-branch-2-v2.md`) lists the new line, and the spec tests enforce it. A3.12 was the same KS5 gap fixed in #78, so it now has data for both schools.
- **A3.14 national column:** Branch 2 read `nat5.ADV_MATHS`, a key that does not exist (the real one is `advMaths`), so England's 30% never showed while Branch 1 showed it. Fixed, and the retention row Branch 1 has is added (dropped when no school has a value). The England figure for AAB in two facilitating subjects, for higher education and for sustained destinations is not published inline by the DfE, so those stay "—": nothing is invented.
- **A4 free school meals:** "(indep — near 0%)" was an unsourced claim, and a generated sentence under the table said "FSM rates are equal (0.0%)" for two independent schools (the DfE's recorded 0.0 for an independent is not a measurement). The row is now absent when no state school is compared, "n/a (independent)" for the independent one in a mixed comparison, and the sentence only compares two state schools. "Pupils on roll" is added so the table survives, as Branch 1's does.
- **Why Caterham and UCS show limited GCSE and EBacc results while Reigate Grammar shows full ones:** Caterham and UCS sit IGCSEs, which the DfE figures do not count (their own data: 2.0-2.2 qualifications per pupil against Reigate's 5.1). The page already says so for independents; nothing to fix.
- **Not done, needs the owner's call:** the KS4/KS5 dividers differ between branches. Branch 1 draws them as bold lines inside the one A3 section ("Key Stage 4 (2024/25)"); Branch 2 draws full-width bars between separate A3 sections ("Secondary — Key Stage 4 (GCSE)"). Recommendation: draw Branch 1's the same bar style, with the same wording.
- **Guard for missing Parts B and C** (a live run returned that content as repeated "A2. Observations" and said "completed"): `hasResearchParts`; if the research reply has no B or C section at all it is asked once more (only while under 70 s of the Lambda's time), logged `call2_missing_parts`, and if still missing Branch 1 answers `partial` and Branch 2 `degraded` with a plain warning. This also fixes TD-029 item 2 (an unparseable reply was reported "completed").
- Tests: 984 offline (30 suites) + 67 browser. The scripted model can now give a different reply per attempt.
- Not yet started: the coverage ledger (task 3 of the owner's three).
- Commits: this change, after `09dcab7`.

### 2026-12-02 (later 6) — Branch 1, cross-checked against the sources (Reigate Grammar School): six findings

Owner pasted a live Reigate Grammar School report and asked six questions. Each was checked against the code and the source, not answered from memory.
1. **"The school sits in IMD decile 7/10": what area?** The decile is real (IMD 2025, England decile 7, rank 22,685 of 33,000). It is for the LSOA containing the school's postcode (E01030621, 1,669 residents), not a radius. The wording "the school sits in" was the model's. The quick-take prompt now says "the neighbourhood around the school", and A7 names the area on every row.
2. **"Admissions policy: Not applicable": where from?** The official register page says exactly that for an independent school (Phase of education: Not applicable, Admissions policy: Not applicable): it has no state phase and no council scheme. It was printed raw. A1 now works the phase out from the ages ("All-through", "Secondary with sixth form") and says "Set by the school itself (an independent school has no council admissions scheme)". A real value (e.g. "Selective") is kept as given.
3. **ISI section "does not start from a line break" and ended mid-word.** `extractISIRecommendations` stopped at the next heading only if it was numbered; 2023+ reports do not number it, so a 250-character cap cut it ("...and other achieve") and every line break and bullet was flattened. It now stops at an unnumbered heading, caps at a sentence, drops a trailing fragment, and gives the intro line plus a bullet list. Also found: that section was flagged RED for every independent school (the rule lower-cased the grade, then tested it against an uppercase `/ISI/`); ISI recommendations are suggestions, so it is now green.
4. **KS5 half empty: cross-checked against the DfE data set.** The source publishes A-level progress for this school (value added +0.04, range -0.07 to +0.15, band Average), average grade A-, best-3 grade A, students at end of study 138, and average points for all four years (51.49, 49.27, 51.35, 47.82). We showed "no data" or dashes. Cause: `sources/ees-school-map.json` is generated and only keeps a mapping it can prove equals the old CSV, so it silently dropped the current-year progress score and band (ambiguous cohort), both grade columns (text) and the two oldest years. `KS5_OVERLAY` in `ees-school.js` connects them (same "A level" cohort the generated map already uses for the prior-year twin), never overriding a generated mapping, and checked against the generated map by a test. One mapping was refused: the DfE's count of A-level students is a different measure from the old CSV's (176 vs 149), so it stays unshown. The band is stored as the old CSV's code 1-5 and shown in words (it printed a bare "2" before, in Branches 1 and 2).
5. **A7 not tied to 0.5 miles.** Only house prices are (sales within 800 m). Income is for the MSOA (~7,000 residents), deprivation, ethnicity and qualifications are for the LSOA (~1,500). None is the school's catchment. Also a real bug: A7's income row read the Crystal Roof source (blocked, TD-001) so it showed a dash although the working ONS income was available (Branch 3 uses it). Fixed, every row now names its area, and a note says none is the catchment.
6. **B2 said "day and boarding".** The register says "Boarders: No boarders". We never read that field. It is now parsed, shown in A1 ("Boarding | Day school (no boarders)"), passed to the model with an instruction that it is authoritative, and Branches 1 and 2 prompts carry the rule. The model can still err; the register fact is shown in A1 beside it.
- Tests: 969 offline (30 suites) + 67 browser. The existing parity tests (new API values vs the old official CSV for reference schools) caught three of my first mappings as wrong, which is what they are for.
- **The pattern behind 4, 5, 6 and 2:** extraction from each source goes through a hand-written whitelist and nothing checks the whitelist is complete, so data that exists is silently never shown. See the owner's question about a unified fix.
- Commits: this change, after `83cbfb9`.

### 2026-12-02 (later 5) — `branch.3.web_admissions`: web research into admissions as a feature flag, off by default

- **Owner's call:** unsure Branch 3 needs admissions research at all; asked for a feature flag. Reasons it earns little: the model was forced to search (`tool_choice: required`) yet the live runs retrieved no pages (C4 said admissions were NOT checked), the forced search adds time and cost to every search, and what matters for choosing already comes from the register without a search (faith-limited, single-sex and selective schools are flagged, and "Access realism" is computed from them). Branches 1, 2 and 4, where a named school makes admissions meaningful, are unchanged.
- **Owner's question: does a flag that is off still cost tokens in the model call?** Only if the flag gates the output but not the prompt. So the rule (now in CLAUDE.md and the architecture page) is: gate the prompt and the tools as well. A branch that is off is refused before any model call (nothing spent). For this flag, off means: no `web_search` tool in the request, no `tool_choice`, no `include`, and the prompt's "You MUST run web searches" paragraph replaced by "Do NOT search the web" (prompt blocks `<!-- if:id -->` and `<!-- if:!id -->`, removed by `applyPromptFeatures` before the request). The tests assert the payload no longer contains the tool or the text, and that the off request is smaller than the on one. Server-rendered sections (B1-B4) are not written by the model, so switching one of those off will save its lookups, not model tokens; model-written sections will need their prompt text wrapped the same way.
- **Behaviour change on deploy:** Branch 3 stops searching the web by default. C4 now says "Web research is switched off for this report, so admissions rules are NOT checked here: read each school's own admissions policy". To switch it back on: set the GitHub variable `FEATURES` to `branch.3.web_admissions:on` and Run workflow (or edit the Lambda variable for an instant change).
- Also confirmed live after #76: B1 header row, A3 table rows complete, A4 "Weaknesses:" on its own line, Branch 1 C1 with no leading pipe, C2 "Reasons to think twice" its own heading, and both A2 and B4 with real walking times from the one router request.
- Tests: 941 offline (29 suites) + 67 browser: `[flag branch.3.web_admissions on]` and `[flag ... off]` (payload, prompt and C4), `applyPromptFeatures` (on, off, parent off, unknown id, no markers, no blank-line runs), and the page-defaults check now only covers branch and platform features (the page does not need the server's lookups).
- Commits: this change, after `a66e5d7`.

### 2026-12-02 (later 4) — A3 "Child fit" inside the table again, "Weaknesses:" run on in A4, Branch 1 C1/C2 layout, B1's first table

- Owner pasted a live response: in A3 the model wrote the child-fit text on the SAME LINE as the last table row, after its final pipe (`| ... | 🟡 | **Child fit:** For a typical child ...`), so the page drew it as an extra cell. `liftChildFitOut` only knew one shape (a row that STARTS with "Child fit"). It now handles three: (1) the last row is a Child fit row, (2) the text is run onto the end of the last row, (3) a Child fit line sits directly under the table with no blank line (markdown reads that as one more table row). The result is always the table, a blank line, then `**Child fit:** text`.
- The same paste showed A4's "Weaknesses:" run onto the end of the last strengths bullet ("... rather than theoretical only. Weaknesses:"). `splitStrengthsWeaknesses` gives it its own line. The word inside a sentence is left alone.
- Tests: 928 offline (29 suites): each Child fit shape, an already-correct body left byte for byte, a school whose name contains "Child Fit" not cut apart, the A4 split, and an acceptance test through the real handler with the exact live text.
- **Branch 1, from a second live paste:** (a) C1's "who thrives here" paragraph started with a table pipe, so the page drew a vertical line; the existing C1 normaliser had even turned it into `| | text` (an empty first cell), so the fix strips any number of empty leading cells. (b) C2's `**Reasons to think twice:**` was glued onto the end of the previous bullet, so it drew indented inside that bullet, and the closing "For your child, this school is a strong fit..." sentence was glued onto the last bullet. New `format-fixes.js` (`splitRunOnLabels`, `splitClosingSentence`, `unpipeProse`, `tidySections`) holds these repairs in one place, used by Branches 1 and 2; the A4 helper from this same change now calls the shared function instead of keeping its own copy of the logic.
- **Branch 3 B1:** the first table (postcode, area, MSOA, LSOA) had no header and no separator row, so the page showed raw pipes. It now has `| Location | Value |` and a separator.
- **Owner's question, not yet decided:** whether Branch 3 needs admissions research at all. The model was required to search the web for admissions of each shortlisted school; the last live run retrieved no pages, so C4 said admissions were NOT checked. Options and a recommendation are in the reply to the owner; nothing changed in code.
- Also in that paste: the schools table still on straight lines with "TimeoutError" (that was #74's deploy; #75 above is the fix, being checked live).
- Commits: this change, after `756044a`.

### 2026-12-02 (later 3) — the walking router HOLDS a second request for ~10 s: one request per search

- #74 deployed green, but the three live checks still showed the schools table on straight lines, and the reason had changed from "HTTP 429" to "TimeoutError", with responses 10 s slower (45-48 s instead of 35 s). So the spacing stopped the refusals but the request was now accepted and held.
- Measured from the sandbox with the exact 25-destination request the Lambda builds: a first call answers in 0.7 s, but once the router has been used, every further call is held until the next 10-second slot (finishes landed at 10.7, 20.7, 30.7 ... 60.7 s regardless of the 0.4 / 1.2 / 2.5 s gaps I tried; after a 6 s pause one was instant again). So the free router serves about ONE request per 10 seconds per address and queues or refuses the rest. That fits every live observation: the stations call (first) always worked; the second call, 1-2 s later, was refused (429) or held past our 8 s timeout. Spacing calls 1.2 s apart, retrying sooner, or queueing could never have worked.
- Fix: ONE router request per search. `fetchWalkingBatch` sends every candidate school AND the nearest stations (39 destinations in the SE16 recording) in a single request; `buildAreaSchoolRows` and `buildStationRows` take its result instead of fetching (they still fetch for themselves if not given one). The timeout is 14 s (was 8 s, under the ~10 s hold) and a TIMEOUT is no longer retried (a retry only queues behind the first). The cassette `b3-se16-area` has the combined request recorded (merge mode).
- Tests: 899 offline (28 suites) + 67 browser. New: one router request per search carrying schools plus stations, both tables get real walks, a timeout is not retried, the default timeout is over 12 s, and a router failure sends BOTH tables to straight lines with the same reason.
- **Limit that remains (TD-031):** the router's limit is per address and the Lambda's address is shared, so two searches within about 10 s of each other (or one from another tenant) will make the second search's router call wait up to the 14 s timeout and then fall back, marked, to straight lines. This free service cannot carry real traffic: production needs a keyed router (OpenRouteService has a free tier with a key) or one we host. Until then the page says plainly when it fell back, and why.
- Commits: this change, after `dc8f8e0`.

### 2026-12-02 (later 2) — the walking router's real answer: HTTP 429; calls now keep a gap

- After #73 deployed (all green, `/api/features` live and correct), the live Branch 3 checks showed the cause the new fallback note was added to reveal: **"the walking-route service did not answer: HTTP 429"** (too many requests), on the schools table in all four live calls, while the stations table (the first router call of the request) always worked. So the free router refuses a second request that follows the first within about a second; #71's queue and a 0.4 s retry were inside that window. From the sandbox two back-to-back calls pass, so it only shows from the Lambda's shared address.
- Fix: router calls take turns AND keep at least 1.2 s between the end of one and the start of the next (`ROUTER_MIN_GAP_MS`), and a 429 or 5xx is retried after 1.5 s (then longer), or as long as the router's `Retry-After` header says, up to 5 s (`ROUTER_BACKOFF_MS`). Tests set both to 0 so the suite does not wait; new tests pass their own values (gap kept, Retry-After honoured, a persistent 429 reported as "HTTP 429" and never a made-up walk). Costs about 1.2 s on a Branch 3 search. If it still 429s live, the next step is ONE combined router request for schools and stations, or a keyed router (TD-031).
- Also confirmed live: the "(approximate centre of SE16)" label appears in the A2, B2 and B4 intros for a district question and the A2 note names SE16 2TU; a full postcode shows plain with "the postcode you gave".
- Timing note: the offline suite now takes about 2.5 minutes on this machine (a warm Branch 3 replay is 9.7 s with or without this change; it makes ~460 replayed requests, 300 of them Land Registry postcodes that the cassette does not contain). Not a regression of this change; worth a look if CI time matters.
- Commits: this change below, after `8f1bdea`.

### 2026-12-02 (later) — feature flags, phase 1: a registry, branches and platform features switchable without a deploy

- **Owner's ask:** a way to turn features on and off, for every branch and for what sits inside them (sections, paywall, analytics, feedback form), with an orchestration layer; decisions: Lambda environment variable is fine for now, the page falls back to built-in defaults if it cannot ask, paywall and analytics are real features.
- **Rollback point:** `865dc9f` (PR #72, deployed green with smoke). A tag `release-2026-12-02-pre-feature-flags` was created in the session but GitHub refused to take it (the tag push was cut off and the tag-creation API is blocked for this session), so it is NOT on GitHub: create it from the Releases page or with `git tag -a release-2026-12-02-pre-feature-flags 865dc9f && git push origin release-2026-12-02-pre-feature-flags`.
- **Built:** `features.js` (registry with parents and defaults; `FEATURES=id:off,id:on` parsed strictly, a typo is ignored and logged; an admin-only `_features` per-request override; a feature is on only if its ancestors are), `GET /api/features`, branch gating in the handler (404 before any lookup or model call), analytics / feedback form / section thumbs / paywall as three separate server-side event gates, `web/feature-defaults.js` plus `app.js` changes (a switched-off feature is REMOVED from the page, and its events are not sent; 3 s timeout then the built-in defaults), `template.yaml` carries an empty `FEATURES`.
- **Tests (880 offline in 27 suites, 67 browser):** every feature needs `[flag id on]` and `[flag id off]` tests or `unit/feature-coverage.test.js` fails (checked by adding an untested feature: it failed, then reverted); that test also fails if the page's defaults differ from the registry's or the branch cards differ from the registry. Off tests assert not just "absent" but "not fetched" (the harness now records every URL requested). The browser tests found one real bug in my own change: hiding the question form with `hidden` does nothing because the stylesheet overrides it, so it is removed. The smoke test now checks the live flags equal the defaults after a deploy.
- **Lasting changes via a GitHub repository variable (owner's ask):** CI passes the variable `FEATURES` to `sam deploy --parameter-overrides "Features=..."`; `template.yaml` has a `Features` parameter feeding the Lambda's `FEATURES`; the manual "Run workflow" button on master now deploys too (it used to deploy only on a push); the smoke job gets the same variable and checks the live flags equal defaults-plus-variable. I installed the real SAM CLI (1.174) to check the format and found two traps: SAM rejects an empty parameter value (CI sends `defaults` for an empty variable) and a space silently ends the value (CI strips all whitespace); odd characters are refused before they reach the shell. The step's script was run against 8 variable values with a stub `sam`, and `sam validate --lint` passes on the template. A console edit of `FEATURES` is still instant and still reset by the next deploy.
- **Known limits:** the first real deploy is the end-to-end test of the variable path; phases 2 (sections and lookups under their branch) and 3 (split `index.js` per branch) are not started. TD-034.
- Commits: on branch `claude/intelligent-shannon-jo1b0c`, to be merged as the next PR.

### 2026-12-02 — the router fix (#71) did not hold live; the page now says why the walking lookup failed

- #71 deployed green (`64fb586`), but three live Branch 3 calls (a district and a full postcode, in turn) ALL showed the schools table on straight-line distances while the stations table had walking times. Before #71 the failure moved between the two lookups; after it, the schools lookup lost every time (it now runs second in the queue, shortly after the stations call). Not reproducible from the sandbox: 60- and 80-school requests, small stations-sized requests, back to back and after a pause, all return 200 in about 0.6 s. So it is specific to the Lambda's egress, and the Lambda's logs are not readable from this environment.
- Rather than guess again, the fallback note now carries the reason the lookup failed (for example "(the walking-route service did not answer: HTTP 429)"), in A2 and B4. That is also honest for the reader. Once deployed, one live call shows the real cause (rate limit, timeout, block) and the next fix can target it. If it is a block or rate limit on AWS egress, the answer is a keyed or self-hosted router (TD-031), not more retries.
- Owner note on B4: when the postcode was picked for an area, the intro should say so. A2, B2 and B4 intros now read "SE16 2TU (approximate centre of SE16)" (`placeLabel` in `area-origin.js`); a postcode the reader typed is shown plain; the "Here (…)" row in the crime comparison keeps the bare postcode.
- Tests: 826 offline. Commits: `8c3df31` (reason in the note) and the one after it (centre label), both on PR #72, after `64fb586`.

### 2026-12-01 (late night, 3) — live check of #70 found the walking router failing under parallel use

- After #70 deployed, two live Branch 3 calls each lost ONE of the two walking lookups (the schools table in one, the stations in the other: "Straight-line distances (the walking-route service did not answer)"); the call before stations and nearby-crime existed had both. From the sandbox four simultaneous router calls all return 200, and the Lambda's logs are not readable from here, so the cause is not proven: the schools table and the stations both hit the same free OpenStreetMap router in the same instant, and the 32 new crime requests add load.
- Fix (small, no guess about the cause beyond that): `fetchWalking` now takes turns (a module-level queue, one router request in flight at a time; each takes about half a second), and waits 400 ms / 800 ms before retrying a 429, 5xx or timeout. Tests: concurrency peak is 1, a failed lookup does not block the next, retries pause. If it still fails live, the next step is one combined router request for schools and stations, or a keyed router (TD-031).
- Commits: `9c89a71` (PR #71, this log update follows it).

### 2026-12-01 (late night, 2) — Branch 3: say where distances are measured from, compare crime with nearby areas, shorter bands text

Owner's three points after merge #69:
- **Starting point made explicit.** Everything (schools, stations, crime) is measured from the centre of one postcode. If the reader gives only "SE16", the code takes the postcode nearest the middle of SE16, which the page never said (it printed "SE16" while measuring from SE16 5LQ). `area-origin.js` writes one sentence (the postcode you gave / the postcode nearest the middle of SE16, and that another street gives different results), shown at the top of A2; B2 and B4 now name the real postcode too.
- **Crime comparison** (TD-032 partly): the same Police UK count is taken around eight points two miles away (same three months), each named by ward and district; a point with no homes within 1 km is dropped; under three comparable areas means none shown. B2 shows the busiest two, here, the quietest two with % difference and a one-line rank. Still counts, not rates, and the page says busy centres always look busier. Costs 8 geocodes + 24 Police UK requests per search (4 at a time). The model is told the relative position and that it may never say "safe".
- **A2 "How the bands work"** cut from about 1,400 characters to four short lines; the exact thresholds (primary +/-10 points, Attainment 8 +/-5, report-card mapping) stay in code, `docs` and TD-031. Kept the line that results are attainment, not progress.
- Crystal Roof was considered for crime (owner's suggestion) and ruled out: it returns 403 from this environment and 405 from the Lambda (TD-001), is an undocumented login-protected site, and we only ever read census fields from it.
- Tests: 819 offline (24 suites) + 48 browser. Cassette `b3-se16-area` re-recorded with the new requests (merge mode).
- Commits: `b3dd6f8`; merged as PR #70 `fd8fb55`; deploy run 46770243371 green, live curl OK (32 s).

### 2026-12-01 (late night) — Branch 3: stations (B4), a readable header, C1 colours, honest housing and sources

Owner's six points after testing SE16:
- **Header answer was plain text.** The model's summary is now "verdict, blank line, **Reality check**, three bullets"; the front end draws the header with the same block renderer as section bodies (`#result-summary`), so paragraphs and bullets show. Branch 1 and 2 quick-take prompts ask for two short paragraphs separated by a blank line.
- **B3 housing.** Nothing was fabricated, but "All types" was the median of ALL sales (82% were flats, so it sat at the flat price), and an even count took the upper middle value instead of averaging the two. Fixed, and the table now shows median, number of sales and share per type, marks types with under 10 sales as a rough guide, explains the "all sales" figure, and warns when a postcode returned the 100-sale page limit (not paginated: TD-033). Cannot be verified live from the sandbox (Land Registry blocks non-UK IPs), so B3 is covered by unit tests and a browser test fed synthetic sales.
- **B4 Connectivity implemented** (TD-024): `stations.js` + bundled NaPTAN register (2,999 stations; rail 2,268, metro 511, tram 220) by walking time through the existing OSM router, ⚠ for river/railway detours, explicit "stations only" caveat. The model is told it has no timetable or line data.
- **C1 rating colours**: `Rating` under a `Dimension` header gets the same chips; `alignC1Ratings` forces the computed rating onto matching rows so the table cannot disagree with the header.
- **C4 had no sources beyond pre-fetched data** because the prompt allowed web search only for admissions and `tool_choice` was `auto`, so the model skipped it and listed guessed URLs. Branch 3 now requires web search (`tool_choice: required`), the prompt makes admissions searches of the shortlisted schools mandatory, and C4 is written by the server (government sources actually used, with links; says plainly "admissions rules were NOT checked" when no web pages were retrieved).
- Tests: 797 offline (24 suites) + 47 browser. Stations were sorted by walking minutes (not distance) after the acceptance test caught a mismatch with the on-page wording.
- Commits: `6e5e2de`; merged as PR #69 `899d46c`; deploy run 46758063371 green, live curl OK (37 s).

### 2026-12-01 (night) — B1 Area Profile: census facts, and no dash cells

- Crime deploy (PR #67, `9a26bdc`): all five jobs green (run 46729200304).
- Owner asked for detail on B1 and B4, then "start with B1". B1 had two problems: the seven deprivation rows had "—" in a Value column (we only fetch deciles) so they looked like missing data, and there was
  nothing on children, qualifications, housing or cars (the qualifications came from Crystal Roof, blocked since TD-001, which also left Branch 2's "% degree-level quals (area)" blank).
- New `census-area.js`: four 2021 Census tables from Nomis at LSOA level (a neighbourhood of ~1,500 people, like the ethnicity table): TS067 qualifications, TS007A age, TS054 tenure, TS045 cars. Free, keyless, ~160 ms each, in parallel;
  the GSS code works directly (no key lookup). Categories are read by Nomis category CODE and the label is checked, and shares must add up to ~100%: if either fails the table is left out, never shown wrong.
- B1 now: one-column deprivation table (overall with score and rank, then each domain's decile; no dashes), then age bands, qualifications, housing tenure and cars, with a note that it is a 2021 snapshot of the immediate streets, not of any school catchment.
  Real example (SE16 5LQ LSOA): 5 to 14 is 8.1%, degree-level 57.7%, private rented 37.6%, no car 49.9%.
- One shared accessor, `areaQualifications(area)` (census first, Crystal Roof as a fallback, naming the source), replaced four separate Crystal-Roof-only reads: Branch 2 A7 now shows 47.6% vs 73.4% (Caterham vs UCS), and the model's area facts name the census source.
- Cost: 4 small requests per search, in parallel with the existing area fetches (Branches 1, 2 and 3 all use getAreaData). The 9 frozen slim-block snapshots changed by one label each (reviewed).
- Not done: B4 Connectivity (a national station register via NaPTAN bundled at build time, then walking times); Crystal Roof's income and occupation rows (Nomis NM_2079_1 could replace occupation).
- Tests: 20 unit (real recorded responses, label/sum safety checks, partial failure, rendering), 4 acceptance on real recorded traffic, a Nomis-down failure mode, 1 live contract, 1 browser. Offline 741, browser 42.

### 2026-12-01 (night) — Branch 3 B2 Crime & Safety from Police UK; a README mishap

- Branch 3's critical-assessment change (PR #66, `15fd652`) deployed: Jest, browser, contract, deploy and smoke all green (run 46724908404).
- **Mistake, fixed:** the #66 commit (`a31f180`) accidentally EMPTIED `README.md` (a one-line helper opened the file for writing before reading it). It reached `master`; the site and Lambda do not use the file.
  Restored from `f320f8e` in this PR. Lesson: read the whole file before opening it for write, and check file sizes after a scripted edit.
- B2 was a placeholder ("not yet available"). New `police-uk.js`: reads the Police UK street-level API (free, keyless) for the postcode point: the last-updated month and the five before it
  (7 small requests, in parallel with the school table, Branch 3 only). Shows the newest three months by category (top eight, rest rolled up, share, total) and six monthly totals with the
  change. Real example (SE16 5LQ, Jul-Sep 2026): 3,643 crimes, Violence and sexual offences 26%, Anti-social behaviour 25%.
- Honest by design: the section says these are COUNTS, not rates (busy, central and nightlife areas record more whatever life is like for residents), that there is no per-head rate or comparison with other
  areas yet, that crimes sit at the nearest anonymised street point, that data runs about two months behind, and that Police UK covers England, Wales and Northern Ireland. A month the API refuses (an area over
  its result cap) is skipped; fewer than three months answering gives "could not be retrieved", never a partial picture and never "no crime". The model gets the facts and is told to make no other claim about crime.
- Still placeholders: B4 Connectivity (TfL StopPoint works but covers London only; a national source is needed) and the "—" Value cells and missing qualifications row in B1 (Crystal Roof, TD-001).
- Architecture page brought in step: sources box now lists census and destinations, Police UK, OpenStreetMap walking routes, and marks Crystal Roof as blocked (TD-001); the Branch 3 row describes the scored table.
- Tests: 17 unit (months, aggregation, failures, rendering, model block), 4 acceptance on real recorded responses, a Police-UK-down failure mode, 1 live contract, 1 browser. Offline 716, browser 41.

### 2026-12-01 (late) — Branch 3: a critical headline, a computed scorecard, and Part B findings

- Owner feedback on a live `SE16` result: the model's headline said the secondary offer was "good" over a table where only one open-access secondary
  school was well evidenced and Good (St Michael's is faith-limited, Harris Academy Bermondsey is girls-only, The Charter School is Weak, City of London Academy has
  no current graded inspection); "Access realism" values (Open, Competitive) in A3 had no source; Harris was offered as a "local non-faith secondary" without saying it is girls-only; "Child fit" sat inside the schools table.
- Now (`area-schools.js`): `assessArea` computes the critical reading from the table by fixed rules (an open-access, Strong/Good-on-both-measures school within a 25-minute
  walk counts; faith-limited, single-sex and selective schools are named as restricted; evidence quality = share with a graded inspection in the last six years). It REPLACES
  the model's scorecard (State primary depth, State secondary depth, Access realism (secondary), Evidence quality, Private options), appends a plain-English **Reality check**
  to the headline, and is handed to the model as facts it must agree with. The prompt now demands criticism (name weak and restricted schools, say what the evidence cannot show,
  never state an admissions fact it did not retrieve) and a Watch-out column. `liftChildFitOut` moves a "Child fit" table row out of A3 into its own line.
  The pasted SE16 table is reproduced in a unit test: secondary depth MIXED (not good), access MIXED, evidence weak/mixed.
- A2 vs A3: A2 is the code-built table of every school within a mile; A3 is the model's shortlist of 3-5 with access, fit and watch-outs.
- Part B (asked after the fact: "did you check missing sections?"; I had not): B2 Crime & Safety and B4 Connectivity are placeholders; B1 Area Profile shows "—" in the Value column
  of all seven deprivation domains and has no qualifications row (Crystal Roof, TD-001); B3 Housing works in production (Land Registry blocks the test environment). B4's text wrongly said
  transport was "assessed in the AI-written sections above": corrected. Feasible fixes, verified live: Police UK (free, keyless; Sept 2026: 1,057 crimes within a mile, by category) for B2;
  TfL StopPoint API (London only) for B4. Not built yet.

### 2026-12-01 — Branch 3 rebuilt as a sorted, scored area table (TD-031)

- TD-030 (PR #64, `1c90b8c`) deployed: Jest, browser, contract, deploy and smoke all green (run 46659627503).
- Owner decisions: one-mile radius for all phases, bands ("let's try" scoring), one table (not separate per phase) but sorted so all-through
  schools are never lost, and the output must serve both "choosing where to move" and "choosing among schools".
- What was wrong: the school list was every school in the SAME POSTCODE DISTRICT (SE16), not a radius, with no quality data; the "comparison grid" was
  model-written from web search. A true one-mile radius around SE16 5LQ is 25 schools; the district filter dropped the rest.
- New `area-schools.js`: candidates = open schools within a mile (any district); real WALKING distance for all of them in one request to a free OpenStreetMap
  router (a river, railway or tunnel can double the walk: St Peter's London Docks is 0.85 mi in a straight line and a 1.9 mi, 44 min walk; flagged ⚠, sorted down);
  per school Ofsted (page only) + headline results (KS2 reading/writing/maths, KS4 Attainment 8, existing parity-verified EES mapping) + bands + overall.
  Phase comes from the age range (primary, secondary, all-through, sixth form, special, independent, nursery); independents/special/nursery are listed, not scored.
- Honesty rules: a grade over six years old is shown "out of date" and not banded (the old timeline fallback had shown St John's as "Good, February 2011");
  area grades or report cards are averaged where Ofsted gives no single grade; an overall resting on one measure says "(results only)"; infants show "n/a (infant school)";
  a note appears when fewer than three secondary/all-through schools are within a mile; if routing fails, straight-line distances are marked `*`.
- The model now receives the same table, is told not to repeat or re-score it and not to run its own school search; the prompt's "School Discovery" web-search steps were replaced.
  The front end draws the band words as colour chips (Branch 3 table only; stale grades stay plain).
- CI's live contract job failed once on this PR: the end-to-end table test saw the free walking router unavailable from the GitHub runner (the direct routing tests passed with a longer timeout, so likely latency). The service is now retried once on a timeout or 5xx, the timeout is 8 s, and the REASON is recorded (log `area_schools_walking.reason`; contract test prints it).
- Findings: Progress 8 is not published for the 2024/25 and 2025/26 cohorts; the KS4 data set has provisional 2025/26 results the pipeline does not use (open decision, TD-031).
- Fixed on the way: two suites that mock `govuk.js` failed to LOAD (an export missing from their mock list) and my grep hid it: check the "Test Suites:" line, not just "Tests:".
- Tests: unit (classification, bands, inspection signal, walking, sorting), render (table, notes, model block), 8 acceptance on real recorded data, 3 failure modes
  (routing down, Ofsted down, EES down), 6 browser (chips, stale grades plain, phone), 4 live contract. Offline 663, browser 40. Live: 25 schools in ~10 s.

### 2026-12-01 — TD-030: school census and leavers' destinations from the EES API

- PR #63 merged (`7c9914a`) and deployed: Jest, browser, contract, deploy and smoke all green (run 46649950205).
- New (branch after #63, `772effd`): `ees-school.js` queries three more EES data sets by URN and rebuilds the old variable names, so the
  renderers needed almost no change: school census (`NOR`, `NORG`, `NORB`, `PNUMFSM`, `PNUMEAL`, `NUMBOARD`), 16-18 destinations
  (`TOT_HEPER`, …), KS4 destinations (`OVERALL_DESTPER`, …). IDs are resolved by name at runtime (cached per container).
- What the reader now sees: Branch 2 A1 "Pupils on roll" for both schools (was a dash); A4 FSM/EAL from the census; Branch 1 A4 for
  independents shows the roll instead of "no data"; "% to higher education" for independents and state schools (Caterham 85.8%, UCS
  75.4%); "Post-16 destinations (2024 leavers)" with the year taken from the data. Verified against the old CSV: its destination values equal
  the API's 2022/23 row, so the API is one year newer than the old data.
- Behaviour changes to know: FSM is now the census "FSM eligible" figure (the old "last 6 years" label is gone); the unexplained
  `ALL_PROGRESSED` row is replaced by the API's sustained-destination %; headings "(2023 leavers)" → "(2024 leavers)" (the A3.6 spec heading
  has no year); the 9 frozen slim-block snapshots were regenerated and the diff reviewed (only those labels).
- Tests: `ees-extra.test.js` (decoding, parity with the old captures, suppression, failure isolation, metadata fetched once, phase
  gating), 5 acceptance tests through the whole pipeline, a census-down failure-mode test, 5 live contract tests. `record-cassettes`
  gained `--merge` (add only requests a cassette lacks, no re-recording drift); 231 orphan blobs from earlier re-recordings removed.
- Correction to an earlier message of mine: the SCHOOL census does not replace Crystal Roof (area-level income and qualifications) or
  the ethnicity index; TD-030 now says so.

### 2026-12-01 — browser test layer (seam 8); two defects it found

- New `__tests__/browser/` (31 tests, `npm run test:browser`): Playwright + Chromium load the real `web/` page; the Lambda
  URL is intercepted and answered with the backend's real output from the acceptance harness (Branches 1–3, a partial
  report, the 429 reply) plus synthetic replies (504, offline, non-JSON, hostile text, empty). Covers Part and phase
  dividers, tables, scorecard, status messages, collapse/expand, thumbs and feedback analytics events, XSS/`javascript:`
  links, `utm_source` stripping, and a 375 px phone (no sideways scroll). Page is loaded under a non-local hostname so it
  takes the production analytics path. New CI job `test-browser`, and deploy now waits for it.
- Defects found and fixed: (1) Branch 1 **A4 Intake & Cohort drew a header-only table** when no pupil metrics were
  retrieved (`govuk.js`; now omitted, with a "no data" line if nothing at all); (2) a stray **"Collapse all" button on
  error and empty answers**: `display:flex` beat the `hidden` attribute (`web/styles.css`).
- New acceptance guard in every scenario: no table is a bare header (fails 3 scenarios without the A4 fix).
- Offline `npm test` is now 570 tests; browser suite 34.
- **Independent schools and GCSE figures** (owner-agreed after reading the Caterham/UCS output): the DfE tables do not count
  IGCSEs, so independents' Attainment 8, English & maths, EBacc and "any qualification" understate results (Caterham English
  and maths come back `0`, science and humanities `z`; UCS maths 0.5%). Now: a one-line italic caveat above the GCSE tables
  whenever an independent school is in the report (Branch 1: under the Key Stage 4 heading; Branch 2: top of A3.1), and the
  header model is told in its data block, and by a rule line in both quick-take instructions, not to rate, rank or pick a winner on
  those figures (`INDEPENDENT_GCSE_READER_NOTE`, `INDEPENDENT_GCSE_MODEL_NOTE`). State-only reports are unchanged.
- **EES API audit** (see TD-030): 159 data sets, only 14 have school-level data, we use 3. Unused and valuable: census
  "School level" (pupil numbers, FSM, ethnicity, first language, boarders), 16-18 study leavers destinations (Caterham: 86% to UK
  higher education), KS4 leavers destinations (state schools), 16-19 qualification VA and A-level maths/science sets.
- **Live check, Caterham vs UCS: the second school's whole column was "—".** Reproduced against live GIAS: the location
  hint "caterham" (the *other* school's town) was applied to University College School, which forced a broad
  "University" retry search: that lookup took 29 s instead of 1.4 s, and GIAS fetches time out under load (I saw
  Caterham fail the same way in the same run). A failed lookup left the school's column blank with no explanation. Fixes:
  per-school location hints (`locationHintsForSchool`; a hint that only appears inside the other school's name is
  dropped), a second go for an unresolved school when another school resolved (`govuk_gias_second_chance`, always
  logged; a lone unknown name is not retried), and a visible A1 note ("_X could not be matched to a school in the
  government register (GIAS)…_"). The exact production cause is not proven (no CloudWatch access from here): the logs
  will say (`govuk_gias_fail`, `govuk_gias_no_result`, `govuk_gias_second_chance_result`).
- Same pasted output, three more defects fixed: the model's header input contained DfE suppression markers as scores
  ("Grade 5+ Eng & Maths % | 0.0% | 0.0%"), so the scorecard rated Caterham "weak" at GCSE maths (the zero-marker rule
  is now module-level and shared by the table renderer and the model block; value-added keeps real zeros); "—%" cells in
  the model block; `undefined/10` in A7 for an unresolved school; a blank A1 phase cell.
- Branch 2 gaps (from the live check: "A3.1, A3.3, A3.7 go one after another"): sub-sections with no data were silently
  dropped, so the numbering had holes and the page looked broken. They are now kept in numbered place as a one-line
  marker (`_empty: true`): "_Not published for independent schools._" (Progress 8, post-16 destinations) or "_No data
  available for these schools._" (everything else, including A3.13 and A3.15, which are in the spec but have no source yet,
  TD-027). Headings come from `COMPARISON_A3_HEADINGS` (exported from `govuk.js`); a test fails if the builder emits a
  heading not in it. The page draws a marker as a quiet italic row with no thumbs. The deterministic A3 analysis is never
  attached to a marker. A divider now also appears when a phase's first section is a marker.
- Branch 1 gets the same rule: Part A's A3 is one section of bold-headed sub-tables, and a sub-table with no data used to
  vanish. It is now its heading plus one italic line ("_Not published for independent schools._" for Progress 8 and
  post-16 destinations, else "_No data available for this school._"), for every topic, KS2 progress, EBacc subject
  achievement, the three "Results over time" tables and both subject-entry tables. Only in the reader's render
  (`tablesOnly`); the model's data block carries no markers. Branch 1's A3 is still one section, so the KS2/KS4/KS5 headings
  stay bold lines rather than the dividers Branch 2 has.
- Two more front-end defects found by the browser tests: whole-line `_italic_` text (`_Not retrieved_` etc.) showed
  literal underscores (renderer now supports it), and on a phone section headings broke mid-word ("ATTAINM/ENT 8") because
  the thumbs squeezed the heading (heading row now wraps). Commit hashes: see the PR.

### 2026-12-01 — test suite rebuilt as a pyramid (PR #62); eight defects found and four fixed

Driven by `docs/architecture.html` (the nine seams). Layout: `__tests__/unit` (pure functions), `component` (one
component on recorded data or mocks), `contract` (live upstream checks), `acceptance` (a whole request), `live`
(paid / needs infrastructure), `support` (shared harness). `npm test` is offline: **520 tests in ~44 s**
(138 unit, 326 component, 56 acceptance); `npm run test:contract` is live (32 checks); `npm run eval` is on demand.

- **Acceptance harness:** real handler + real `govuk.js` against recorded government HTTP (`fixtures/http/`, 8
  scenarios, 4.8 MB, content-addressed gzip) with a scripted model (`support/fake-model.js`). `npm run
  record-cassettes` re-records; HM Land Registry is stubbed as 403 (it refuses non-UK IPs). It asserts status and
  header, model-call order, **no HTTP the cassette lacks**, `govuk_manifest` flags (which proves Parent View end to end),
  A1/A3 content, the merged page against the wiremock spec, and Part / phase dividers; failure modes cover model
  429/garbage/500, EES down, Ofsted down and an unknown school.
- **Eval (on demand, never CI):** `scripts/eval.mjs` runs the REAL model on the FROZEN cassettes and applies the
  deterministic half of the eval: spec structure, header shape, and a grounding check (every number in Part A
  observations must be in the data block). Judge-model rubric is the next layer. Dry-run proven; not yet run with a key.
- **Contract tests for every remaining source** (GIAS search, Ofsted, Parent View, FBIT, ISI, postcodes.io, IMD, ONS,
  Nomis, Land Registry) plus the LA data sets. Land Registry reports INCONCLUSIVE from non-UK CI IPs.
- **Wiremock compliance:** `support/wiremock-spec.js` parses the specs' "Section order" blocks; renderers are checked
  against them for all four branches. **Analytics contract:** the CloudWatch dashboard's own queries are parsed and
  every event/field a widget reads must exist on every selected event (mutation-checked).
- **Tests refactored because they gave false confidence:** `name-resolution.test.js` tested a pasted COPY of the regex
  logic (now the real exported functions; 6 cases diverged). `capture-fixtures.mjs` lived under `__tests__/`, so plain
  `npm test` ran it and rewrote fixtures from live services (moved to `scripts/`, writes to `*-captured/`). The CI
  `--testPathPatterns` list had silently skipped 90 tests until recently (CI now runs plain `npm test`). The standalone
  Crystal Roof check that no CI job ever ran is now a contract test.

**Defects found and FIXED**
1. **Parent View blank for every state school.** Ofsted changed the results markup (chart URLs → CSS-variable bars) and the
   look-back stopped one cycle before the data. Parser rewritten, window widened (parallel, 6 cycles); 12 component tests
   on real pages. Definition for the owner to confirm: "bullying dealt with well" and "concerns dealt with properly" are
   computed over parents for whom the question applied (Redriff: 48% / 82%, not 15% / 61% of all respondents).
2. **"Compare A School and B School" merged into one name**, forcing a model call (and, if it timed out, a search for the
   merged string). `splitComparisonNames`, Branch 2 only.
3. **Observations without a table (A5 absence, A6 finance for independent schools) dangled after A7** — visible in the real
   Caterham-vs-UCS report. `interleaveVerdicts` now keeps them in numeric position.
4. **GIAS website kept the link text "(opens in new tab)"**, so the independent-fees scraper requested garbage URLs.

**Defects found and NOT fixed** (tracked, pinned as expected failures so they cannot be forgotten — TECH_DEBT TD-028/029)
- Crystal Roof API answers 405: gross household income and degree-level qualifications blank in production (TD-001/028).
- Branch 2: a model-call-2 failure drops every server-rendered table (Branch 1 returns a partial report).
- Branch 1: unparseable call-2 output is reported as "completed" (an HTTP error correctly gives "partial").
- An unresolvable school gets a full-looking report of dashes ("This is —, the subject of this report.").
- Branch 3 draws the "Part A — Official Record" divider twice.
- Also noticed: an independent school's A3 is flagged red (Attainment 8 compared with the national average, though its
  pupils sit IGCSEs); the Branch 1 spec `output-wiremock.md` is stale (numbering predates the current Part A).

### 2026-12-01 — architecture page; docs-only merges no longer deploy

- Added `docs/architecture.html`: components (front end, `govuk.js`, model call 1 header assessment, model
  call 2 section assessments, response pipeline, analytics), the four branches, the planned paywall between the
  two calls, and a table of nine test seams saying what to mock, what to run for real and what to eval.
  Recorded design intent from the owner: **every branch makes two model calls** — call 1 builds the summary /
  traffic-light header (the free tier), call 2 assesses each section from the government data (behind a future
  paywall). Branches 1 and 2 do this today; branches 3 and 4 still make one call ("split planned").
- `deploy.yml`: `push` now has `paths-ignore` for the root docs files and `docs/**`, so a docs-only merge no
  longer redeploys production. Markdown under `functions/research/.md/` (runtime prompts) still deploys.
- PR #60 deployed at `52122b1` (CI run 46543291282: Jest, contract, deploy, smoke all green).

### 2026-11-30 (evening) — follow-up fixes after the live Caterham check (PR #60)

The first live Caterham report after the PR #59 deploy showed A1/A3 populated, but also three defects:
- **Text format regression (mine).** The old CSV carried text like `"75.0%"`; the API returns bare numbers
  (`"75"`). Tables lost their `%`, and — more importantly — downstream code that compares strings
  (the "0.0%" suppression) stopped working, so the Quick Take claimed "0.0% in English and maths" for an
  independent school (its pupils sit IGCSEs, which DfE counts as 0). Fix: the generator records each variable's
  old text format (`u`, `dp`) and the adapter renders it exactly; the parity test now compares exact
  strings (it compared numbers before, so it could not see this). Verified: no "0.0%" English & maths in the block.
- **Generator was non-deterministic.** Filter keys were serialised in whatever order the API sent them, so
  the same filter combination could fail to match across schools; two runs gave 105 vs 88 KS5 mappings.
  Canonicalised and verified identical over 5 runs. Side effect: KS2 coverage rose from 27 to 73 mapped
  variables (renderer-used 17 → 25 of 48), so the map deployed in PR #59 was the weaker one.
- **KS4 "Local Authority" column blank.** DfE re-issued the KS4 LA data set (v2.0.1, 2026-10-28): 8 of the
  36 hardcoded indicator ids and one filter id vanished, and the query now needs the Total option of 15
  filter groups. `getLAPerformanceKS4` now resolves ids by column name at runtime and passes every Total.
  Found while verifying: the old EBacc-entry LA numbers were misaligned (see TD-027), so those rows are
  now "—" instead of a plausible-looking wrong number.
- **Branch 2 (compare) rendering — reported by the owner after reading the Caterham vs UCS output
  ("like reading an endless newspaper", KS5 seemed thin).** Findings, reproduced locally with the 2026-10-09
  captures (so none of it was caused by the data migration, except the VA score):
  1. No dividers between phases: the comparison tables are separate sections with flat `A3.n` headings.
     Fix: the first section of each phase carries `_phaseLabel` ("Primary — Key Stage 2", "Secondary — Key
     Stage 4 (GCSE)", "Sixth form — Key Stage 5 (A-level)"); `web/app.js` draws a `.phase-divider` above it.
  2. KS5 was only partly rendered: the wiremock's A3.16 (KS5 results over time) and A3.17 (KS5 subjects
     entered) were never implemented in `renderPartAComparison`. Both added (A3.13 / A3.15 are "hidden when
     no data" in the spec and remain unimplemented).
  3. **Missing figures rendered as `0.0` / `0.0%`** (disadvantaged, EAL, SEN, "to higher education", A-level
     VA...). Root cause, present since the helpers were written: `_parseNum(null)` returned `Number(null)`
     = 0. Fixed at the source (null → NaN) and the comparison renderer now treats DfE's `0 / 0% / 0.0%` as the
     suppression markers they are ("—"), except progress/VA/gap rows where 0.0 can be real. Rows with no data
     for any school are dropped, and a section left empty is removed (wiremock: "hidden when no data").
  4. Regression from the data migration: the A-level value-added score (0.3 / 0.2 with band 2 in the old
     output) is not available at school level in the new API, so A3.12 is now hidden rather than showing a
     fake 0.0 (VA for 2024 still appears in A3.16 from the prior-year column).
- Tests: 399 offline (adds `branch2-comparison.test.js` — dividers, KS5 sections, no fake zeros, labels survive
  the handler pipeline; CI subset widened), 388 before that (adds LA replay of real responses incl. a simulated id re-issue, format regression
  tests) and 19 live contract tests (adds KS4 LA columns/values and KS2/KS5 LA plausibility). The contract
  suite previously did not cover the LA data sets — that is how the KS4 LA break was missed.
- Contract job flake (PR #60, 2026-12-01): the GIAS detail-page check timed out once from the GitHub runner
  (26s, `getGIASDetails` returned null); the one allowed re-run passed. The test now probes the page first with
  retries and fails with the status / redirect / first bytes. GIAS is slow and can fail from cloud IPs; with
  `govuk_gias_detail_fail` always-logged the same failure would now be visible in production logs.
- **Correction (2026-12-01):** this entry first said the AI's A7 text quoting "mean household income £38,600" might be
  a hallucination. It is not: £38,600 is the real ONS *net* household income for the area and is in the data block (the
  grounding checker confirms it). The real defect is inconsistent sourcing and labelling: the Branch 1 table row is Crystal
  Roof's mean *gross* income (blank since 2026-12-01, API now answers 405) while Branch 2's row labelled "Mean household
  income" shows the ONS *net* figure. The pupil census (A4) and absence remain TD-027.

### 2026-11-30 — merges and deploys (PR #58, PR #59); decisions

- **PR #58** (wiremock branch → `master`, merge commit `3ba1d2a`): 71 commits from
  2026-05-19 → 2026-10-09 plus two commits added on 2026-11-30 (`npm audit fix`, Pester
  retired). CI first failed on the audit gate (not this PR's: lockfile identical to `master`,
  dev-only advisories published since May) and on 2 stale Pester tests (this PR's: June UI
  work). Both fixed, then merged; the CI deploy succeeded.
- **PR #59** (EES API repoint, merge commit `2f647e2`): see the next entry. CI green
  (380 offline tests + 15 live contract tests), merged, deployed by CI.
- **Decisions:** LLM evals are **on demand only** (no scheduled runs); the contract job does
  **not** gate deploys; scaling/bundling the performance data is deliberately deferred.
- **Learned:** the live site had been deployed by hand from a branch, so "what's deployed"
  could not be read from git; the Deployment history table above now records it. A silent
  failure (redirect → HTML → quietly discarded) is why the outage was invisible for weeks;
  hence the always-logged events and the contract tests.
- Merging docs-only changes redeployed production (CI deployed on every push to `master`); fixed on
  2026-12-01 with `paths-ignore` (see Testing & deploy).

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

### 2026-06-24 → 2026-06-25 — Branch 3 v2 arc (reconstructed from git; first logged under 2026-10-09, dates are the commit dates)

- `3ff5b8b4` simplify Branch 3 postcode resolution + fix syntax error
- `c4dd4a45` exact outward-code matching (SE16 no longer matches SE1)
- `7b5d36eb` tighten Branch 3 radius from 2mi to 1.5mi
- `405f8cdb` server-rendered A2 with ALL schools, no AI curation
- `b140c739` TD-026: inject Ofsted grades into Branch 3 school list
- `b18c6643` TD-008 done: bundled GIAS index + Branch 3 proximity search
- `6cf80fb2` Branch 3 v2: school-first ordering + server-rendered Part B
- `d42d1b4a` Branch 3 wiremock v1 + backup current prompt

### 2026-06-23 — feedback widget, pipeline tests (reconstructed from git)

- Per-section feedback widget (U-01) with optional email/comment, pressed state and abuse
  prevention; `POST /api/feedback`, analytics + CloudWatch dashboard table; "Buy me a coffee"
  removed (U-05, `bf69489`). 71 pipeline contract tests and 7 feedback-route handler tests.
  Several debugging commits (sendBeacon vs fetch, `hidden` attribute) suggest these were iterated
  against a live deployment — the manual deploys noted in the Deployment history.

### 2026-05-29 → 2026-06-01 — Branch 2 fixes (reconstructed from git)

- Branch 2 hallucination fixes and bare Part B sections (`4910096`); server-rendered Parent View
  comparison section (`a437035`).

### 2026-05-19 → 2026-05-22 — Part A server-rendering and wiremock alignment (reconstructed from git)

- "Prompt 2 working version": server-rendered Part A tables, unified name resolution, 22K data
  injection (`a2158ff`); slim block aligned to the Part A wiremock A1–A8 (`8609f42`);
  `renderPartA`/`computeFlags` headings aligned (`72dab68`); `enforceObservations` added and
  fixed over 2026-05-21; C1 table normaliser and its structural contract tests (`a1fe150`,
  `e220ace`); BC prompt observations rewritten (`8a7ec65`). Branch 2 tests/mocks fixed
  (`b76e581`, last CI deploy before 2026-11-30).

### 2026-05-01 → 2026-05-06 — KS4/KS5 subject data (reconstructed from git)

- KS4/KS5 subject tables with grade percentages, SEN section, scalable EES CSV pipeline
  (bundled `sources/*subject-entries*.json`). Repeated CI deploys on 2026-05-06.

### 2026-04-09 → 2026-04-30 — foundations, prompts, ISI support (reconstructed from git)

- 2026-04-09: hardened live research flow + API docs (`codex/secure-research-config`);
  2026-04-12: architecture diagram; 2026-04-18: server-side Ofsted PDF parsing;
  2026-04-20: SAM `CodeUri` per function.
- 2026-04-22: Branch 1 prompt v2 (full A/B/C structure, FBIT census CSV fix, QTS data; PR #2).
- 2026-04-28: location-aware school lookup (#3); default model `gpt-5.4-mini` (#4); independent
  school ISI inspection support (#5) and ~50 follow-up PRs through 2026-04-30 (#6–#57):
  Ofsted sub-grades from the graded PDF, Parent View historical fallback (TD-009),
  deterministic verdict flags, source extraction, KS2/KS4/KS5 tables, DfE variable mapping docs.

### 2025-06-14 — initial uploads

- Data files only (`main`): `202405 468 data.xlsx` (+ CSV/PDF exports) and `Oxford 20-23.xlsx`.

## 2026-12-02 — Branch 1 uses the Branch 2 phase dividers
- Branch 1's A3 drew "**Key Stage 4 (2024/25)**" as a bold line; Branch 2 draws a bar ("Secondary — Key Stage 4 (GCSE)", "Sixth form — Key Stage 5 (A-level)"). Now one wording (`PHASE_LABELS` in `govuk.js`, shared by both) and one bar (`.phase-divider`). Branch 1's A3 body carries a `::phase::` line that `web/app.js` `renderBodyText` draws as the bar; the model block keeps its plain headings. Tests: `branch1-missing-sections` (component) and a Caterham Branch 1 browser test.

## 2026-12-02 — Branch 4 off by default
- Decision (user): not enough official data behind Branch 4 (admissions backup routes is a single web-research call, no pre-fetched government data), so `branch.4` now defaults to **off**: the page shows three cards, a `POST` with `prompt_branch_4` is refused with the usual 404 before any lookup or model call, and `GET /api/features` says so. Defaults changed in `features.js` and `web/feature-defaults.js` (a test keeps them identical).
- To switch it back on: set the GitHub repository variable `FEATURES` to `branch.4:on`, then Actions > Test and Deploy > Run workflow on master (or, at once, edit the Lambda env var `FEATURES`). Tests that exercise Branch 4 now state `branch.4:on` explicitly (scenario `b4-southwark-backup` carries it); new test: Branch 4 is refused by default with nothing fetched or sent to the model.

## 2026-12-02 — Ledger backlog parked (decision)
- The 538 undecided DfE figures (KS2 15, KS4 448, KS5 75: counts, confidence ranges, subject grade shares, splits, non-A-level KS5 courses) are not to be shown on the pages now. Possible later use: a customer data extract; that would mean keeping and labelling the figures the page currently drops. Recorded in TD-035. Branch 4 deploy (#81, `8fdbcb7`): run 46969986758 green incl. smoke; live `/api/features` says `branch.4: false` and a Branch 4 POST gets the 404.

## 2026-12-02 — Branch cards share the full width
- `.branch-grid` was a fixed four-column grid, so with Branch 4 off the three cards filled only three quarters of the frame. Now one column per card (`grid-auto-flow: column`), so 2, 3 or 4 cards fill the row; on a tablet-width page (two columns) an odd last card spans the whole row. Browser tests for 3, 2 and 4 cards and the tablet case (they fail on the old CSS).

## 2026-12-02 — Ticket TD-036: front-page UX feedback
- A reviewer's annotated screenshot and four comments (remove the hero, put the branch choice inside the question widget with per-branch inputs, simplify the headings, make the verdict stand out in the answer) are logged as one ticket, TD-036 in `TECH_DEBT.md`, with the code facts checked and a four-PR order. Nothing built yet; three questions for the user are listed there.
- Deployed: branch cards share the full width (PR #82, `5e37c45`).

## 2026-12-02 — Smoke test `partial`: the retry now says what was missing
- The smoke test (Branch 1, "Tell me about Eton College in one sentence.") failed twice (#80, #82 deploys) with `status: partial` and "Part B and Part C came back incomplete". Reproduced live: 1 run in 6 (the other 5 `completed`, 23 sections). Cause: that is the #79 guard firing. The question asks for one sentence and the model sometimes obeys it for the whole answer and leaves out Parts B and C; the retry re-sent the identical request, which tends to give the same reply.
- Fix: the second attempt (Branch 1 and Branch 2) appends a note to the question saying the previous reply left out Parts B and C and that every section must be written even for a short question; both prompts (`prompt_branch_1_bc_v1.md`, `prompt_branch_2_compare_schools_v2.md`) now say, under Response Structure, that a length instruction in the question applies to the summary only. Tests: failure-modes (only the retry carries the note; the rule is in the instructions). Not yet deployed; after deploy, repeat the question about 10 times live and count `partial`.

## 2026-12-02 — Front page rebuilt question-first (TD-036 steps 1-3)
- Removed the hero, "three-step flow" and numbered steps. One heading, "Find the right school with confidence", and one widget: the branch choice is tabs (segmented control, shares the full width, driven by the feature flags as before), a one-line hint, then fields that fit the branch (Evaluate: school + optional "what matters"; Compare: two schools + optional; Area: postcode or area + optional; Backup options, when switched on: one situation box). Typed values survive switching tabs; a missing field is named and focused. The page still sends `{branch, question}`: the fields are joined into one sentence (checked against the live backend for Branches 1-3).
- Compare is two fields, not three: the backend treats "A, B and C" as two schools. Bug fixed on the way: the empty "Answer" card showed before the first question.
- Tests: new browser tests for the first screen (no hero text, field and button on a 390x844 phone), tabs inside the widget, per-branch labels and placeholders, composed questions, values kept across tabs, missing-field messages, no empty answer shell; the width tests now cover desktop, tablet and phone. 1006 offline, 78 browser.

## 2026-12-02 — Branch 1: the header called the least deprived area "among the most deprived"
- User report (Alfred Salter Primary, Southwark, A7 says IMD 10/10 = least deprived): the header said "IMD decile 10, so it is among the most deprived areas" and the scorecard rated "Neighbourhood deprivation" **weak**. A7 and its observations were right. Cause: the quick-take block gave the model "IMD decile (1=most deprived) | 10/10" with no words, and a model reading "10/10" next to "deprivation" took it as the worst score.
- Fix: (1) `imdPlain()` puts the direction in words wherever the model sees the decile (quick-take comparison block, slim block, full-detail table): "10/10: among the LEAST deprived 10% of areas in England (not a concern)"; (2) the quick-take rules say decile 8-10 is a positive and must be copied from the words; (3) `correctDeprivationRow()` replaces the model's deprivation scorecard row with what the data says (1-3 weak, 4-7 mixed, 8-10 good), so the rating cannot be wrong; (4) a prose misread is detected and logged as `imd_direction_mismatch` (not rewritten, so watch the log). Bug found by its own test: a missing decile (null) was read as decile 0. Nine frozen slim snapshots changed by this one line each.
- Not changed: the page-visible A7 and Branch 2 tables still show "1 = most deprived" in the label. The Branch 2 quick take got the same plain wording but no scorecard override.

## 2026-12-03 — Verdict block at the top of an answer (TD-036 step 4)
- New feature `platform.verdict_block` (default on). A headline (about 14 words) and one reason, with a colour bar, above the scorecard chips; the old summary follows as "The short version". Branch 1 and 2: the cheap first model call also returns `verdict {headline, reason}` (strict schema + prompt block, both removed when the flag is off, so no tokens are spent). Branch 3: computed from `assessArea` (no model), same facts as its scorecard and reality check. Colour: Branch 1 from the scorecard ratings (`verdict.js` `toneFromScorecard`), Branch 2 neutral, Branch 3 from the assessment; never the model's choice. If the parent filled "What matters to you?", it is echoed under the verdict ("For you: ...").
- Fallbacks and checks: no usable headline = no verdict and the page shows its plain header; `verdict_missing` and `verdict_tone_mismatch` are logged. Tests: 28 unit (verdict.js), flag on/off acceptance for all three branches (off: nothing in schema, prompt or response), 7 browser tests (order, size, colours, echo, plain fallback, flag off removes the block, phone width). 1041 offline, 85 browser.

## 2026-12-03 — Verdict block: first live check, two fixes
- Deploy of the verdict block (#85, `66e49e9`): run 47218441503 green (smoke result: see the next entry if it failed). Live, six questions across Branches 1-3: a verdict on every answer, no warnings, colours as designed. Two problems found by reading them:
  1. **Green bar over "Probably not the best fit for a creative child who finds exam pressure hard"** (Reigate Grammar + a note). The colour came from the scorecard, which rates the school, not the fit. Fix: the model also returns an `outlook` (positive, mixed, negative: how the headline reads for THIS parent) and it can only LOWER the colour (`toneWithOutlook`): negative = red, mixed = at most amber. Branch 2 stays neutral.
  2. **Branch 3 headline "Strong choice of state primaries" for 4 of 23.** The scorecard's "strong" means three or more, which over-sells it. The headline now gives the counts ("4 well-rated state primaries within a mile, but only 1 well-rated state secondary open to any child"). Not changed: the scorecard's depth rule itself (count, not share); worth revisiting.
- Tests: 12 new unit cases for the outlook and the Branch 3 wording; 1053 offline, 85 browser.

## 2026-12-03 — Branch 3: B5 Area Assessment (user request)
- New section `B5. Area Assessment`, after B4 and before C1: the model's critical reading of B1-B4 (safety and crime, housing and prices, who lives here, getting around, what the data cannot tell you, bottom line). New feature `branch.3.area_assessment` (parent branch.3, default on).
- Grounding: the model had never seen B1-B4 (only the crime and stations blocks and the schools). It is now handed the SAME text the parent sees (`area-b5.js` `areaAssessmentModelBlock`: the rendered B1-B4 bodies, with their scope notes, plus the IMD decile in words), told to use only those figures, to say "not available" where there are none, to avoid "safe"/"dangerous" and estate-agent words. The section starts with a fixed line saying it is an AI reading. `takeB5` removes it from the model's list and the server places it; it is dropped (and logged `b5_dropped`) if the feature is off or there were no area figures, and `b5_missing` is logged if the model skips it.
- Off = no facts block, no prompt instruction, any B5 returned is dropped. Not yet seen with the real model: check the wording live after deploy.
- Tests: 9 unit (area-b5), flag on/off acceptance (on: prompt, facts, order, intro line; off: nothing sent, a rogue B5 dropped and logged). Wiremock spec for Branch 3 lists B5. 1062 offline, 85 browser.

## 2026-12-04 — Feedback tickets on Trello (built, off)
- User asked to connect the feedback form to a Trello board through the Lambda. Built `feedback-tickets.js` and wired it into `/api/feedback` behind `platform.feedback_tickets` (default off, child of `platform.feedback_form`). Settings come from three GitHub Actions secrets (TRELLO_KEY, TRELLO_TOKEN, TRELLO_LIST_ID) -> `sam deploy` parameters (key and token NoEcho) -> Lambda env; the deploy passes them only if all three are set. Credentials go in the Authorization header, never in the address or a log line. Details and limits: TD-037.
- Trello access for me (reading the board) works through the environment's network secret for api.trello.com (HTTP 200, one board "My Trello board" with Trello's starter cards). It is read-only, so renaming or cleaning the board is waiting on a read+write token or on the user doing it from the plan (board "School Scanner feedback"; lists New, Triage, Needs info, Backlog, In progress, In review, Done, Won't fix / duplicate).
- Tests: 12 unit (feedback-tickets), flag on/off and failure-mode acceptance, wiring test for the deploy step and template. 1077 offline, 85 browser.

## 2026-12-04 — Trello board set up; cards get a branch label
- With a read+write Trello token saved as the environment's network secret for api.trello.com, I set up the board (only that board): renamed to "School Scanner feedback"; archived the six starter cards (reversible); lists New, Triage, Needs info, Backlog, In progress, In review, Done, Won't fix / duplicate; labels Bug, Wrong data, UX, Idea, Praise, Question (the six default colours, renamed) and Branch 1, 2, 3; a board description explaining each list. The "New" list id (for the secret TRELLO_LIST_ID) is `6a099235aaac282271316989`.
- PR #87 now also puts the branch label on each card: `feedback-tickets.js` finds the label named "Branch N" on the list's own board (two small GETs, once per Lambda container, cached; a failed lookup is retried next time and never blocks the card). Tests: 4 new unit cases; 1081 offline.
- Process change (user): I no longer ask the user to type "merge" or other commands; decisions are asked as clickable questions, and I keep explaining what was done and keep this log current.

## 2026-12-04 — Decisions by click: merge policy and open questions
- User decisions (answered as clicks): (1) Claude merges when CI is green, then verifies live and reports; it stops and asks first for red or skipped CI, secrets, deploy settings or production data. Recorded in CLAUDE.md. (2) No prompt rule for sensitive notes in "What matters to you" (stays as is). (3) Tighten Branch 3's B5 "Bottom line" and add a log-only check for numbers not on the page: to do. (4) Trello cards for the main feedback form only (as built).

## 2026-12-04 — Delivery backlog on Trello; feedback form stays open
- User decisions (clicks and messages): PR #87 merged (feedback tickets on Trello; feature still off). A separate Trello board, not Jira, holds the delivery backlog; TD items move there; from now on every request the user makes is logged as a card for traceability.
- The user created the board ("School Scanner Delivery"); I shaped it (lists Inbox, Backlog, Ready, In progress, In review, Done, Parked / won't do; labels Request, Bug, Tech debt, Feature, UX, Data, Needs review, Branch 1-3) and archived an empty duplicate I had made. 36 TD items were copied as cards (TD-036 in Done; TD-001 to TD-028 labelled "Needs review" because their status is not recorded in the file and some may be done) plus cards for this week's requests. Link, ids and workflow: `docs/delivery-board.md`; rules in CLAUDE.md; `TECH_DEBT.md` now says it is history.
- Page: the feedback form no longer disappears after a send. It stays open, clears the text (the email stays), shows a "sent" notice that fades after 5 s, sends nothing for an empty box, and rests the button for 1.2 s against double clicks. 5 new browser tests; 90 pass.

## 2026-12-04 — Feedback form live; Branch 3 B5 bottom line tightened and checked
- PR #88 (feedback form stays open; delivery backlog docs) deployed (run 47309590217 green). Checked live in a browser with the send request intercepted: empty box sends nothing and says so; a send keeps the form, clears the text, keeps the email, shows "Thank you, sent"; a double click sends once; a second report works; the notice fades after 5 s. The delivery-board cards for both requests moved to Done.
- B5 (user decision by click): the "Bottom line" bullet may now only use figures from the block (one figure that matters beyond the schools, what it does and does not show, one thing to check in person) and must not say anything about demand, popularity, desirability, safety or the future; "demand" and estate-agent words are banned in the prompt. New log-only check `b5_check` (`area-b5.js` `b5Check`): how many numbers B5 uses, which of them are NOT in the figures the model was given (`ungrounded`, `ungroundedCount`), and market words in the bottom line (`bannedInBottomLine`). It never changes the page, and is not run when `branch.3.area_assessment` is off. Watch the log for `ungroundedCount > 0`.
- Tests: 10 new unit cases and 1 acceptance test; 1087 offline, 90 browser.

## 2026-12-04 — B5 live check pending; delivery board lanes and priority order
- PR #89 (B5 bottom line tightened, log-only `b5_check`) merged (`d8695c6`); deploy and live check follow in the next entry.
- Delivery board (user decisions): one intake lane, so Inbox is archived and Backlog is the intake; "Ready" renamed "Waiting on you" (only cards that need the owner); **Backlog order is the priority, higher = closer to delivery**. I reordered the Backlog as a first proposal (confirmed-open user-visible issues first, then open recent tech debt, then TD-001 to TD-028 by severity) and added six cards for issues found this week that were not written down: Branch 3 "primary depth" counts schools not share; Branch 1 sometimes missing a Part B section; review TD-001 to TD-028; Eton called "mainstream"; Branch 4 needs real data; watch the smoke-test flake. `docs/delivery-board.md` and CLAUDE.md updated to match.

## 2026-12-04 — Decision: the feedback form reuses the existing Trello token
- User decision (after asking about a second token, and about the risk of a never-expiring token): the app reuses the existing never-expiring read+write token for now. Backlog card "Trello access: use separate tokens per use, rotate them, and keep the account to these boards" holds the proper fix. Risk as explained: the token reaches the whole Trello account (today only the School Scanner workspace: delivery and feedback boards, plus an archived duplicate); the copy on the Lambda is readable by AWS users; revoking it would also cut Claude's access.
- The "Turn on feedback tickets" card (Waiting on you) now lists the remaining owner steps without a second token: GitHub secrets TRELLO_KEY, TRELLO_TOKEN (the same token), TRELLO_LIST_ID = 6a099235aaac282271316989; FEATURES = platform.feedback_tickets:on; run Test and Deploy; send one real feedback.

## 2026-12-04 — Feedback tickets are live
- The owner added the GitHub secrets TRELLO_KEY, TRELLO_TOKEN, TRELLO_LIST_ID and the variable FEATURES=platform.feedback_tickets:on. I started "Test and Deploy" on master (workflow_dispatch, run 47314551159, commit 333af06) over the API. The deploy log says "Trello feedback tickets: configured"; the live `/api/features` reports `platform.feedback_tickets: true`.
- Live test: one feedback posted to `/api/feedback` created a card in the New list of the feedback board within seconds: title `[Branch 3] ...`, label Branch 3, the text quoted, branch, section and time. The test card was archived.
- Delivery board: the cards "Feedback form creates Trello cards" and "Turn on feedback tickets" moved to Done. Still open: the Backlog card for separate tokens and rotation (the app and Claude share one never-expiring read+write token).

## 2026-12-04 — Branch 1 and 2: retry when ONE research section is missing (delivery card, Backlog item 2)
- Seen live 2026-12-03: one of four Eton runs came back without B1, and nothing noticed, because the retry guard (PR #79) only fired when ALL of Part B and C were missing.
- Fix: each branch has a list of core research sections (`REQUIRED_RESEARCH` in `format-fixes.js`: Branch 1 B1-B4 and C1-C3; Branch 2 B1-B3 and C1-C2; B5 and C4 stay optional). One shared helper `retryMissingResearch` (used by both branches, replacing two copies) asks once more when any is missing and there is time, with a reminder that now NAMES the missing sections; it keeps the better reply (the retry is used unless it is missing more) and a retry that fails (timeout, HTTP error) can no longer cost the reply already in hand (`call2_retry_failed` is logged). If sections are still missing after the retry the answer is kept (status completed) with `_warning: "Some sections are missing from this answer: B1. Ask again if you need them."`; all missing still gives partial (Branch 1) or degraded (Branch 2) as before. Logged: `call2_missing_parts` with `missing`.
- Cost to watch: a reply missing one section now takes a second call (about 25 s more). Look at how often `call2_missing_parts` attempt 1 appears.
- Not changed: the page does not show `_warning` text (it is in the API response and the log).
- Tests: 8 new acceptance and unit cases; existing retry fixtures made complete. 1094 offline, 90 browser.
- Parked on the owner (card in Waiting on you): how the Branch 3 depth rating should treat the share of schools; options and the Kingston/Hampstead numbers are on the card. The click question was declined, so nothing was changed.

## 2026-12-04 — Branch 3: strong selective and faith schools are no longer invisible (user: "Kingston has best grammar schools in uk")
- Found live (KT1): Tiffin School (boys only, selective, 0.6 mi) was in the school table and named "restricted" in the reality check, but the scorecard said State secondary depth **Weak** and the verdict said "no well-rated state secondary open to any child". Those counts only include schools open to any child, by design.
- Added (the depth rating RULE is unchanged; that decision is parked with the owner): (1) `assessArea` returns `restrictedAll`, the Strong or Good state schools with entry criteria (either phase, listed once); (2) a scorecard row "Schools with entry criteria" (only when there is at least one; a "Weak" for none would be a false alarm) saying which, with their criteria, and that they are not counted as open to any child; the C1 prompt table has the row too, so the model's table lines up; (3) the Branch 3 verdict headline adds "; plus Tiffin School (boys only, selective), strong but entry is by its criteria" (or a count and one name); the colour is unchanged. The depth note already named the restricted schools.
- Not done, on the board: a wider (about 3 mile) search for selective schools only, so Tiffin Girls' and similar appear (Backlog card); the depth-rating rule (card in Waiting on you).
- Tests: area-assessment and verdict unit cases for Kingston-style data; the three tests that pinned the five-row scorecard now expect the sixth row when such schools exist. 1100 offline, 90 browser.
- Also live: PR #92 (retry when one research section is missing) deployed green (run 47323694982). It cannot be forced live; watch the log for `call2_missing_parts`.

## 2026-12-04 — Kingston follow-up: selective schools lead, the entry-criteria row is unrated
- PR #93 deployed (run 47326651851, green) and was checked live on Kingston KT1, Hampstead NW3 and Manchester M20 2RA. It worked mechanically but read wrongly: the five "strong schools with entry criteria" in Kingston were mostly FAITH primaries, so the headline named "St John's C of E Primary School (faith)" and buried Tiffin School (selective, the grammar school the owner meant), and the new scorecard row said "Strong", which over-claims (a faith or selective school is only an option if the child qualifies).
- Fix: selective schools sort first (`restrictedAll`); the headline names up to two selective schools with their criteria and only COUNTS the faith or single-sex ones ("...; plus Tiffin School (boys only, selective), strong but entry is by test, and 4 faith or single-sex schools"); with faith only it counts them and gives one example; the scorecard row is `unknown` (not rated) and its note names three schools at most (selective first) and says why it is not rated. C1 will show "Unknown" for that row. The depth rating rule is still unchanged.
- Tests: new headline cases (one, two, many selective; faith only; none), ordering and name-cap cases; 1103 offline, 90 browser.


- **Checked live after PR #94 (merge 4aa9e82, run 47329864324 green, smoke test passed):** KT1 headline reads "1 well-rated state primary within a mile, but no well-rated state secondary open to any child; plus Tiffin School (boys only, selective), strong but entry is by test, and 4 faith or single-sex schools"; NW3 and M20 name one faith school as an example and count the rest; the "Schools with entry criteria" row is Unknown in all three. The Kingston card is Done. Seen in passing, not fixed: scorecard notes read "1 state primaries" and "Only 0 of 2 ... is" (small wording fix, to be carded).

## 2026-12-04 — Ofsted: show the latest graded inspection when the latest one is ungraded (feedback ticket, Branch 1)
- Ticket (feedback board, Branch 1): "Ofsted is listed as ungraded following an inspection on 06 January 2026 ... it would make sense to show the latest graded status". The other new ticket ("Testing whether email appears") was the owner's own test of the form (email shows in the card as intended): nothing to fix.
- Cause: the Ofsted provider page no longer prints the grade next to older inspections in its timeline (only "School inspection: (PDF)"), so the code found no graded inspection and showed only "Ungraded inspection". The grade is in the older report PDF ("Overall effectiveness Good"); Nov-2025 report cards have no single overall grade at all.
- Fix (`govuk.js`): when the latest inspection is ungraded, read the up-to-two most recent earlier full inspections' reports and take the first with an overall effectiveness grade (`parseOfstedTimeline`, `earlierGradedCandidates`, `overallFromReportGrades`); Part A, the model's data block and the slim block add "Latest graded inspection: **Good** (24 March 2022) — report". Checked live on Latymer School (URN 102055): latest 15 April 2026 ungraded (report card), last graded Good, 24 March 2022. Not done for the 20+ school area tables (light mode): one extra PDF per school is too slow there.
- Tests: 4 unit cases on the real timeline markup. 1107 offline, 90 browser.
- Process: delivery cards link to the feedback ticket they came from, and the feedback ticket links back (rule in CLAUDE.md and docs/delivery-board.md; done for this ticket).

## 2026-12-04 — Feedback tickets say which build they came from (user: "pass the current app version (gh branch) so we could see where the defects were raised")
- Only master deploys, so the branch is always master; what tells builds apart is the commit. The deploy now records the short commit id (`${GITHUB_SHA:0:7}`, checked as hex) as the SAM parameter `AppVersion`, which reaches the Lambda as `APP_VERSION` (not secret). Each feedback card gets "App version: 4aa9e82 (link to the commit)" (or "not recorded" if unset or not a plain commit id), and the `feedback` log line carries `version`.
- Owner chose "commit on every ticket" (clickable question). This touches deploy settings (`template.yaml`, `.github/workflows/deploy.yml`): the owner approved it first, and it is in PR #96 beside the Ofsted fix. Old cards have no version.
- The owner also asked that a delivery card raised from a feedback ticket be linked to it (done both ways for the Ofsted ticket; rule in CLAUDE.md and docs/delivery-board.md).
- Tests: 3 new unit and 2 acceptance assertions, 1 wiring test, and the wiring test that pinned the first `OVERRIDES+=` now pins the Trello one. 1110 offline.

## 2026-12-04 — PR #96 deployed; live checks; Ofsted line missing from the table (fixed); measured model cost
- PR #96 (Ofsted latest graded inspection + app version on feedback tickets) merged (d5d1640) and deployed (run 47348009985, green, smoke test passed). **Version live:** a test feedback ticket showed "App version: d5d1640 (commit link)" (the test card was archived).
- **Ofsted check live found a miss:** on The Latymer School the model's text said "latest graded inspection was Good in March 2022" (it had the line in its data block) but the A2 table did not show it. Cause: my edit had landed in the independent-school branch of `renderPartA`, not the state-school one. My unit tests covered the helpers but not the render, so CI was green. Fixed (one line moved), and a render test now covers A2 for a state school, no line when there is none, and no line for an independent school; it fails without the fix. Lesson: a feature that adds a line to a table needs a test that renders the table.
- **Measured with the owner's OpenAI key** (real `gpt-5.4-mini` on frozen data, about 0.30 USD): Branch 1 0.04-0.055 USD, 34-36 s, 1-2 searches; Branch 2 0.046 USD, 38 s; Branch 3 0.014 USD, 23 s (no search). Quick take is about 1.2k in / 0.35k out, so a cheaper model there saves about 0.002 a request. Nano for everything: Branch 1 did zero web searches (loses sourced research); Branch 3 on nano 0.004 USD (one sample, similar quality). Recommendation: keep mini. Earlier estimates (0.06-0.13) were about double. The real exposure is the missing per-visitor rate limit (card in Waiting on you; worst case about 40-50 USD an hour).
- **Ofsted fix confirmed live (PR #97, f11088b, run 47351416830 green, smoke passed):** The Latymer School's A2 table now reads "Latest graded inspection: Good (24 March 2022) — report" under the ungraded 15 April 2026 inspection. The Ofsted delivery card and its feedback ticket are Done.

## 2026-12-04 — Cost protection: a daily limit on answers (user: chose per-visitor and daily limits; "let's limit them to 500 per day so far")
- Why: every answer costs about 1.5-5.5 US cents (measured earlier today) and the Lambda address is public with no limit, so a bot could cost roughly 40-50 USD an hour.
- What: `rate-limit.js` (feature `platform.rate_limit`, default on). Two counts per UTC day in a small DynamoDB table: **10 answers per visitor** (a hash of the IP address and the day, so no address is stored and a visitor cannot be followed across days) and **500 answers for the whole site**. Over either, `POST /api/research` returns HTTP 429 with a plain message ("You have used today's 10 answers. Please come back tomorrow." or "The site has reached its daily limit of 500 answers...") BEFORE any government lookup or model call, so a refused request costs nothing. The admin key is not limited. It never blocks a visitor because of our own failure: no table configured, the AWS library missing or a DynamoDB error all let the request through and log `rate_limit_error`. The page shows the message in the status line and a "Daily limit reached" card. Feedback, analytics and the features call are not limited.
- Cost cap now: 500 answers x 0.015-0.055 USD = about 7-28 USD a day at most (before: unlimited). The limits are the SAM parameters `RateLimitPerVisitor` (10) and `RateLimitPerDay` (500): change them in the deploy, not in code.
- Deploy settings changed (`template.yaml`): new table `RateLimitTable` (pay per request, rows expire after 3 days by DynamoDB time-to-live), an `dynamodb:UpdateItem`-only permission on that table for the research Lambda, three environment variables. The owner is asked before this is merged.
- Not covered: the OpenAI spend limit in the OpenAI dashboard (only the owner can set it); someone with many IP addresses can still use the whole daily 500, which is the intended ceiling.
- Tests: 12 unit cases (keys hide the address, limits, new day, no address, failing counter, messages), acceptance on and off tests through the real handler on a recorded scenario (refused before any lookup or model call; address never stored; other visitors and the admin key unaffected; off counts nothing), a template wiring test, a browser test for the page. 1125 offline, 91 browser.

## 2026-12-04 — Cost limits deployed (after an AWS permission fix); Branch 3 area names; the limit made checkable
- **Deploy of #99 failed first** (run 47373957627): the GitHub deploy role `GitHubActions-SchoolScanner` was not allowed to create the DynamoDB table. CloudFormation rolled back (UPDATE_ROLLBACK_COMPLETE): production stayed on the previous build the whole time. The owner added an inline policy (DynamoDB table actions on `table/schoolscanner-*`, and `iam:PutRolePolicy/DeleteRolePolicy/GetRolePolicy` on `role/schoolscanner-*`) and the re-run (workflow_dispatch, run 47376802151, commit e35b600) went green, smoke test included. `/api/features` now lists `platform.rate_limit: true`.
- **Live test of the limit was inconclusive:** 14 requests from this machine all got 200, but the proxy it goes through changes its outgoing address from request to request, so the per-visitor count was spread over several addresses; and from outside a counter that fails open looks the same as one that works. Production logs cannot be read from here. So the research response now carries `X-Answers-Used: <this visitor's count today>/<limit>` (or `unavailable` if the counter failed and the request went through), which shows from outside that the counter really counts. Not sent when the feature is off. Tests: on, off, and failing-counter cases. Check after deploy: `curl -si` a research request and look for the header.
- **Branch 3 with an area NAME (user: "Branch 3, section B is hidden for some reason", live answer for "Schools near Bellsize Park London"):** cause: official data (schools table, Part B, computed scorecard) was only fetched when the question had a postcode or outcode, so a plain area name sent the model off to write everything from memory. Fix (`place-lookup.js`, feature `branch.3.place_lookup`, default on): look the name up (postcodes.io places, then OpenStreetMap Nominatim, which knows Belsize Park), take the postcode nearest that point and carry on as for a typed outcode, with the origin note naming the area ("the postcode nearest the middle of BELSIZE PARK"). A name nobody can find gets a plain request for a postcode and NO model call (title "I could not find that place"). The user's spelling "Bellsize" does not exist (OpenStreetMap has "Belsize Park"), so that exact text gets the postcode request; a misspelling-tolerant search is not built (to discuss). The shared "nearest postcode to a point" helper now serves both the outcode path and the place path.
- Tests: 14 unit cases for the place lookup, 3 acceptance cases (on: found and full data; on: not found, no model call; off: no lookup request), 1 browser case. 1144 offline, 92 browser.
- **Confirmed live (PR #100, e6c5056, run 47382716960 green, smoke passed):** the `X-Answers-Used` header showed 1/10, 4/10 and 1/10 on three requests from three addresses, so the daily counter reads and writes the real table and is not failing open (cost-protection card Done). "Belsize Park" returns the full Branch 3 answer measured from NW3 4QS ("the postcode nearest the middle of BELSIZE PARK"); "Bellsize Park" returns "I could not find that place" with no model call (Branch 3 card Done). The tests used about 20 answers of today's site count (500). Open for the owner: a monthly spend limit in the OpenAI dashboard.

## 2026-12-04 — UI refresh, step 1: calmer look, a short page on phones, headings that work from the keyboard (delivery card "Improve School Scanner results UI for mobile and WebView")
- Housekeeping first (owner's decisions): misspelled place names stay at the plain postcode request (no fuzzy search); the depth-rating card and a new "OpenAI monthly spend limit" card are in Parked / won't do; PR #101 (log) merged. The release tag `release-2026-12-04-before-ui-refresh` on master 24c405c (same code as the deployed e6c5056) could not be created from here (the proxy refuses tag writes): the owner is given the commands to push it.
- Measured before changing anything: a real Branch 1 answer (The Latymer School) was **31,907 px tall on a 390 px phone**: 24 boxed section cards inside a boxed result inside a boxed panel; tables cut off with no cue.
- Changed (CSS and `app.js` only, no backend): the palette from the card (page #f7f4ee, white surface, navy #18243a, grey #5d6470, burnt orange #b85e32 for buttons and marks; the TEXT accent is a touch deeper, #a8532a, because the card's orange gives 4.1:1 on the page background and 4.9:1 is needed for small text); sans for headings and labels, serif for the reading copy; one surface instead of boxes inside boxes (sections are flat rows with a thin divider); heading rows are 44 px tap targets with a +/− mark; each heading holds a real button (Tab, Enter and Space work, `aria-expanded` is announced, visible focus ring); on screens up to 700 px the sections start closed (the toolbar button says "Expand all"), open on wide screens; the per-section thumbs are hidden on a closed section and their label is hidden on phones; the hover dimming is for mouse devices only. Result: the same answer is **4,359 px** on the phone (and the verdict, evidence rows and short version read first).
- Tests: 2 new browser tests (phone: closed, buttons, Tab+Enter, Space; wide: open), 1 test updated to look inside the heading button, the "no data" marker kept compact. 94 browser tests pass. The pager, grouped accordions, table scrolling, form labels and the WebView device checks are the next steps on the board.

## 2026-12-04 — UI refresh, step 2: tables that work on a phone (owner: "then go ahead with step 2"); thumbs and privacy draft
- Owner decisions: the per-section 👍 👎 are for beta testers and behind the feature flag `platform.section_feedback` (default on; off hides them everywhere and logs no event); each vote sends one analytics event (branch, section heading, rating) that is logged with the app version. They are hidden while a section is collapsed and shown in the heading row once it is open (owner: "It's ok if they are hidden on collapsed view"); I had briefly made them visible on closed sections, reverted, and added a phone test for the open-section behaviour. A draft privacy notice was written and sent for approval (not published; findings: the page's "approximate location logged" claim is wrong, no cookies or browser storage are used, the Lambda log group has no retention period).
- Step 2 (front end only): (1) **sticky row label**: in tables of three or more columns the first column stays in view while the figures scroll sideways; (2) **"Swipe to compare →"** cue above a table that is actually wider than its box (measured when a section opens and on resize), hidden once you have scrolled; (3) **two-column tables stack** into label / value rows on screens up to 700 px (the header row is hidden from the eye only, and the tables carry explicit ARIA roles so a screen reader still reads a table with column headers); (4) **columns that hold only numbers are right-aligned** (header too, tabular digits); (5) darker header, horizontal row rules only; (6) scrolling boxes are keyboard-reachable (`tabindex=0`, `role=region`, a label). (7) Found while testing: tables with seven or more columns used a fixed layout that gave a nine-column table one letter per column (vertical headings); they now size to their content and each figure column keeps at least 4.75 rem, so they scroll instead of being squeezed. Before: the two-column Latymer school-identity table was cut off ("Admissions policy | S…"); now it is label and value rows.
- Tests: 5 new browser tests (swipe cue and sticky label and semantics; stacked two-column tables; desktop two-column unchanged; numeric alignment; thumbs on a phone) on top of step 1. 99 browser tests pass.
- Not in this step: caveats beside the figures they qualify and the comparison filters (they need content changes as well as layout), grouped accordions and the contents list (step 3).
- **UI steps 1 and 2 live and checked (PR #102, 2dcfb3b, run 47391304939 green):** the live page files are byte-identical to the repo; a real answer rendered with them at 390 px shows the closed section list, the swipe cue, the sticky row label, stacked two-column tables and right-aligned numbers. Cards "Beta testers: thumbs" and "Mobile: tables adapt" are Done; the umbrella card stays In progress for steps 3 to 5.

## 2026-12-04 — UI refresh, step 3: grouped accordions, a contents list and a real waiting state (owner chose step 3 next)
- **Grouped accordions** (the design on the delivery card): the long list of sections is drawn as a few accordions with a section count each. Branch 1 and 2: **Official record** (A1, A2 and A4 to A7), **Academic performance** (A3 and its observations, with the KS2/KS4/KS5 bars inside), **School life and admissions** (Part B research), **Verdict and sources** (Part C). Branch 3: Schools nearby, Area data, Verdict and sources. The groups are decided from the Part label the server puts on the first section of each part; an answer with no Part labels (an error, a short answer) stays a flat list. The old Part A/B/C divider bars are replaced by the group titles. On a phone (up to 700 px) the groups start closed and the sections inside start open; on wider screens everything starts open. "Expand all / Collapse all" acts on the groups. Real buttons with `aria-expanded` and `aria-controls`; each section keeps its own +/− and thumbs. Measured on the same real Branch 1 answer at 390 px: 31,907 px at the start of the day, 4,359 px after step 1, **2,470 px** now.
- **Contents list** ("Jump to": one link per group) above the answer on screens wider than 700 px; a link opens its group, scrolls to it and moves focus to its heading. On a phone the closed groups are the list.
- **Waiting state** (card "Mobile: improve the waiting state"): while an answer is on its way the form shows a progress bar, a running timer and the expected time for that question type (about 35 s one school, about 40 s a comparison, about 25 s an area: measured today), asks the reader to keep the page open, and offers **Cancel**. Cancel aborts the request (no error card, the form is ready again, a `question_cancelled` analytics event with the time waited). A cancelled request that had already started still costs the model call and counts toward the daily limit.
- **A bug caught by the tests on the way:** the new group wrappers lacked `min-width: 0`, so a wide table made its scroll box (and the page) wider than the screen (863 px on a 375 px phone) and the swipe cue never showed. Fixed.
- Tests: browser suite rewritten where it assumed the flat list (draw order, Part dividers, Collapse all, phone state) and extended: groups and their counts, contents list and focus, group and section toggles independent, thumbs in an open section on a phone, the waiting state (timer, expected time per type, Cancel). 104 browser tests pass.
- Next on the card: step 4 (form labels, "what happens next", per-mode prompt text, the data note and privacy page after the owner approves the draft), caveats beside figures with the comparison filters, and step 5 (real-device WebView checks).
- **UI step 3 live and checked (PR #104, 10efe75, run 47396476302 green):** the live page files are byte-identical to the repo; a real answer rendered with them at 390 px is 2,470 px tall (four accordions with counts, closed on a phone). Cards "Mobile: improve the waiting state" and "Mobile: detailed sections collapsible" are Done; "summary first" stays open for the short key-findings block; the umbrella card stays In progress for step 4, the caveats and filters, and step 5.

## 2026-12-04 — Privacy notice: parked by the owner
- Owner: "i did a release tag a while ago" (the tag is done), then asked to finish the privacy note; when asked for the facts it needs (who runs the site, contact email, log retention, feedback retention) the owner answered "i'm not ready for privacy notice" and gave only one: feedback cards are kept until resolved, then 12 months. Nothing is published or linked. The draft is saved as `docs/privacy-notice-DRAFT.md` so it is not lost.
- Still true and worth knowing: the data note on the page says "Your question and approximate location are logged anonymously", but the code does not log the visitor's location, and question text (first 200 characters) is kept in the Lambda logs with no end date. The wording and the retention are for the owner to decide when they take the notice up again.

## 2026-12-04 — Branch 3: independent schools get real information in the A2 table (user: "Is there any way we can get public useful information on independent schools? ... Feels a bit shallow for independent")
- Checked live (Belsize Park, NW3 4QS): 24 independent schools, every one with Inspection "—", Results "—", Overall "not scored". The data was available (Branch 1 already shows it for one independent school) but the area table never used it.
- Owner chose "Inspection and results columns". **Inspection:** a bundled index of the latest ISI report for 1,195 independent schools (`sources/isi-judgments.json`, built by `scripts/build-isi-judgments.mjs`, about 8 minutes, refresh once a term after `build-isi-index.mjs`): 997 graded (751 Excellent, 229 Good, 16 Sound, 1 Unsatisfactory), 150 compliance-only, 48 unreadable, 1,143 with the school's own postcode taken from the front of its report. `isi-lookup.js` matches a school to its ISI report by **postcode** (GIAS postcode = the report's postcode), never by name alone (names repeat: a wrong match would put another school's result on the page), plus a shared distinctive word in the name when several ISI schools share a campus; a tie gives nothing. No network at request time. A school ISI does not cover falls back to its Ofsted page (the light fetch). The cell shows "ISI: Excellent (November 2021) · [report](link)", marks a report over six years old "out of date" (the state-school rule), and says "ISI compliance inspection, no graded judgment" for compliance-only reports. **Results:** the DfE's A-level average grade where the school (to age 18) has one.
- **Decision made while testing: no GCSE figure for independent schools.** The first version also showed Attainment 8, and the live run gave University College School 15.9 and Fine Arts College 11.3: most independent schools sit IGCSEs, which the DfE's figure leaves out, so the number is absurdly low and would sit beside "ISI: Excellent". A footnote was not enough; the figure is not looked up or shown, and the notes under the table say why. The notes also say about three in four ISI-inspected schools are rated Excellent, so the label alone does not separate them.
- Still "not scored": independents are never banded or ranked against state schools. Not built: fees (no central source; school websites are unreliable: a fixture parsed UCS fees as 210 to 11,437 a term) and Charity Commission accounts (needs a free API key from the owner).
- Result on the same live query: 18 of 24 independent schools now show an inspection result (was 0), 5 show an A-level grade, run time unchanged (about 22 s).
- Tests: 12 unit cases for the ISI lookup (postcode, name check, ties, wording, out of date), 10 for the independent rows and cells (ISI first, Ofsted fallback, A-level only when the school goes to 18, GCSE never, throwing lookups, model block, notes); the Branch 3 cassette was re-recorded in merge mode (+9 government requests); two older tests updated (the independents-not-sent-to-Ofsted test; the criteria length limit).

## 2026-12-04 — Branch 3: one shared results rule, banded independents, and a missing phase is looked for further out (user: "What will happen if you will have only primary schools in the area? ... a shared logic to join up any relevant results into a traffic light system")
- Checked first (offline, real scoring code): a primary-only area with six Good primaries got State secondary depth = **Weak** and Access realism = **Weak** (red) only because no secondary lies inside the one-mile search, and the bar was amber; an empty area got every row Weak and a "caution" bar. A-level fed no traffic light for any school.
- **Owner's decisions (clickable):** results measures **follow the key stages the school teaches**; independents get a **Results colour and a full Overall** (ISI judgment mapped Excellent = Strong, Good = Good, Sound = Mixed, Unsatisfactory = Weak); a missing phase is shown as **Not rated**, and then, asked what else could be done, **"look further out for the missing phase"**.
- **The shared rule** (`area-schools.js`, spelled out under the table): each measure is banded against England with the same four bands: primary reading, writing and maths (points vs England 62%), secondary Attainment 8 (vs 46.1), and NEW sixth-form A-level average points per entry (vs England 36.1, from `NATIONAL_AVG.KS5.AVG_PTS`; five points = half a grade: Strong from +5, Good from 0, Mixed from -5). A school's **results band is the average of the measures for the key stages it teaches** (primary KS2; to 16 Attainment 8; to 18 also A-level; all-through all three; an independent school A-level only, because most sit IGCSEs, which the DfE's GCSE figure leaves out: UCS showed 15.9). Its **overall band is the average of the inspection band and the results band** (before, an all-through school's three measures were averaged flat, so results counted double). With one measure only it says "inspection only" or "results only".
- **Independent schools** are now banded like any school: inspection from the bundled ISI index (matched by postcode; a report over six years old or a compliance-only report is shown but not banded) or Ofsted; A-level results where the school goes to 18. They are still NOT part of the state-school assessment (depth, access, evidence). State schools with a sixth form now include A-level in their results band, so some existing colours can shift.
- **A missing phase:** no state school of a phase inside the mile = **Not rated** (never Weak); the colour bar comes from the phases that can be rated; with nothing to rate there is no colour verdict ("neutral") and the words say so. NEW **look further out** (feature `branch.3.further_out`, default on): when a phase is missing, the nearest state schools of that phase up to **3 miles** (straight-line, nearest five, labelled) are listed in a second table with the same bands; the scorecard row is rated from them **but capped at Good** (none is within walking reach); the access row, the reality check, the verdict headline ("...no state secondary within a mile (1 of 5 within 3 miles are well-rated and open to any child)") and the text the model is given all say so. Not searched (switched off or no phase missing) keeps the plain wording.
- Real case recorded as a test scenario: KT4 8PG (Cheam): 11 primaries within a mile and no secondary; 5 secondaries listed 1.2 to 1.6 miles away (Cheam High School Strong, Richard Challoner Strong, ...), State secondary depth Mixed, verdict "mixed".
- Not done: public-transport times (no free reliable source; distances beyond a mile are straight-line), sixth-form colleges stay listed, not banded; fees and Charity Commission accounts (needs an API key).
- Tests: shared-rule cases (19), further-out and missing-phase cases (17), independent banding (rewritten, 16), flag on/off acceptance on a recorded primary-only area, the b3 cassette re-recorded (merge) and a new `b3-primary-only` cassette; older tests updated (an all-through school now has three measures; verdict colour for an absent phase; criteria text length).

## 2026-12-04 — Branch 3 shared results rule, independents and further-out: live check (PR #107, merge 3aff5ff, run 47416484403 green, smoke test passed)
- **Belsize Park (NW3 4QS), live:** 20 of 23 independent schools show an inspection result (ISI or Ofsted; was 0 of 24 this morning). A-level results are banded where the school goes to 18 (South Hampstead High and University College School Strong, LSI Independent College Weak). 11 schools have an Overall colour (7 Strong, 3 Good, 1 Mixed); "inspection only" or "results only" is said where one measure is missing. No independent school shows a GCSE figure. The three without an inspection result are schools ISI and Ofsted have no readable report for.
- **Cheam (KT4 8PG), live:** matches the recorded scenario: 11 primaries within a mile and no secondary, five secondaries listed 1.2 to 1.6 miles away with bands, State secondary depth Mixed (capped at Good because none is within walking reach), verdict "mixed", missing phase shown as Not rated, never Weak.
- Delivery cards "Branch 3 (A2): independent schools are listed with nothing but name..." and "Branch 3: one clear logic for areas with missing phases..." moved to Done with this check as the comment.
- Not built, still open: asking the child's age, a local-authority fallback when nothing is in reach, public-transport times, school fees and Charity Commission accounts for independents (needs a free API key).

## 2026-12-05 — Bug: a school typed with a curly apostrophe resolved to an unrelated school (owner's screenshot: "Reigate St Mary’s Primary" answered as "Canley Children's Centre")
- **What the owner saw (iPhone, Branch 1):** School "Reigate St Mary’s Primary", "What matters to you?" "Can middle class fit in?". The answer was about Canley Children's Centre (Coventry), title "(unknown)".
- **Cause, two faults.** (1) A phone types a curly apostrophe (’). The name extractor only knew the straight one, so "Mary’s Primary" no longer matched and it fell to a looser pass, which took **"Can middle"** from the second box as a school name. (2) `lookupSchoolURN` picked the best of whatever GIAS offered with no check that any word matched: for "Can Middle" GIAS offered an open Coventry children's centre, which won on "open" alone.
- **Fix (`govuk.js`):** `plainQuotes` makes curly quotes plain at the start of name extraction and lookup; `withoutMatters` cuts the "What matters to me: ..." sentence before names are searched for (that box is about the child); `lookupSchoolURN` now accepts a school only if it shares a distinctive word with the name asked for (`sameWord`: equal, one the start of the other, or a typo of up to two letters in words of five or more; school-kind words like Primary or Academy do not count; a name made only of such words is not filtered), otherwise it returns nothing and `outcome.noMatch` is set. The filter runs after the location-hint retry, which can add tiles. GIAS's `&#39;` is decoded in official names. `SCHOOL_WORDS` moved to module level and is shared.
- The same input now resolves to Reigate St Mary's Preparatory School (Surrey), the only school GIAS returns for that name (it lists it as closed).
- Tests: `unit/school-match.test.js` (15 cases: quotes, matters sentence, `sameWord`, lookup with a mocked GIAS page: unrelated open school rejected, best-of-related chosen, misspelling kept, type-words-only unfiltered, apostrophe decoded). All 1,231 offline tests pass.

## 2026-12-05 — School not found: say so (no invented answer) and suggest the closest names (owner: "summary is hallucinating - no school found" / "It's a misspelled name. Maybe we should do something about it. And suggest the correct name?")
- **Checked first:** the owner's screenshot ("Alameda Middle School", KS2 figures for a middle school) was the old bug: re-running the pre-fix code on "Dunsmow school. What matters to me: Can middle class fit in?" gave names ["Dunsmow School", "Can Middle"], and "Can Middle" resolved to Alameda Middle School (a "Middle deemed secondary" school, hence KS2). PR #109 (3f99dcb) removed that. On the live site after it, "Dunsmow school" resolved nothing, and the model, given no data, wrote "I'm treating this as Dunmow St Mary's Primary School" from its own knowledge.
- **No school matched: no answer is written** (`schoolNotFoundResult` in `index.js`, Branch 1; Branch 2 when neither school is found). The response is `status: school_not_found` ("I couldn't find that school", what to try), the model is **not called** (no cost, no invention), and the log has `research_request` status `school_not_found`. When the register itself did not answer (`fetchFailed`) the title is "I can't check that school right now" (`reason: register_unavailable`). One school of two found keeps the comparison as before. This retires the known defect pinned as `test.failing` in `failure-modes.acceptance.test.js` ("an unresolvable school gets a full-looking report"); the test now passes for real.
- **"Did you mean" (`school-suggest.js`):** the closest **open** schools by name from the bundled GIAS register (26,562 schools, no network, no model, 30 to 260 ms), up to three, shown in the answer with authority and postcode ("Dunmow St Mary's Primary School (Essex, CM6 1…)") and returned as `suggestions`. Offered, never picked (the owner's standing "we can't be second guessing"). Words are compared by `wordSimilarity` (equal; start of the other, closer length scores higher; one slip 0.85, two 0.7; two swapped letters count as one slip); a misspelt kind-of-school word ("Grammer", "Scool") is ignored for matching but ranks schools of that kind first; only guesses within 0.1 of the best are shown; nothing is shown for nonsense ("Zzqx Vwrp Academy") or a name made only of school-type words. Examples: "Fortismer School" gives Fortismere School alone; "Reigate Grammer School" gives Reigate Grammar School first.
- Tests: `unit/school-suggest.test.js` (real register), `unit/school-not-found.test.js`, three acceptance cases (unknown school, register down, Branch 2 neither found; each asserts no model payload).
- **Open question to the owner (screenshot "A section observations are doubled. And A3 missing"):** not a data bug: on the live Caterham answer there is no repeated text. The "Observations" sections are numbered like the section above (A2 / A2 Observations ...), so they look doubled, and A3 sits in the separate "Academic performance" group (collapsed on a phone), so Official record jumps from A2 to A4. The owner skipped the clickable choice; no layout change made yet.

## 2026-12-05 — Bug: every A-observation shown twice (owner's PDF of a Dunottar School answer: "A section observations are doubled. And A3 missing")
- **What the PDF showed (Branch 1, Dunottar School, independent):** A2, A4, A5, A6 and A7 each had two "Observations" sections with different wording (one with bold-label bullets, one plainer), so Official record said 17 sections where a normal answer has 12. Not a design effect: it came from the model's second call, which sometimes writes each A-observation twice in one reply; `interleaveVerdicts` inserts every A-section it is given and nothing removed repeats. It varies run to run (a live re-run of the same question did not double).
- **Fix (`enforceObservations`, shared by Branch 1 and 2):** step 0 keeps the first "A<n>. Observations" for each number and drops later ones (the first follows the prompt's bold-label format); an exact heading match only; logs `observations_deduped` with the count. Test in `unit/response-pipeline.test.js` failed first (both drafts present), then passed; a second test pins that a differently-worded heading is left alone.
- **"A3 missing" is the layout, not a lost section:** A3 sits in the "Academic performance" group, collapsed on a phone below Official record, so Official record jumps A2 to A4. The owner did not answer the clickable choice (title the groups with their numbers, or move A3 back into numeric order), so no layout change yet.
- Also seen in the same PDF, not changed: the page's data note still says "approximate location are logged"; the code does not log location (privacy notice is parked).

## 2026-12-05 — Layout: A3 back in the official record (owner: "Move it back. It was there for a reason")
- Step 3 of the UI work had given the school's results (A3 and its observations) their own "Academic performance" group, so Official record jumped from A2 to A4 and the owner reported A3 as missing. The group is removed: A3 is drawn inside **Official record in numeric order** again (A1, A2, A3, A4 ...), phase dividers (KS2/KS4/KS5) and tables unchanged. A grouped answer now has three accordions: Official record, School life and admissions (or Area data), Verdict and sources; Branch 3 is unchanged (Schools nearby, Area data, Verdict and sources). `web/app.js` `groupKeys` and the `GROUPS` table; no server change.
- Browser tests updated from four groups to three and one added: the official record's A numbers are never out of order and there is no group of its own for the results. A first edit of mine changed one assertion too many (a count of collapsed groups after opening one); caught by the browser run and fixed.
- Not yet done: the "no repeated section heading" check across every recorded scenario (the observations duplication was not caught by tests because the scripted model never repeats a section).

## 2026-12-05 — Live confirmation of PRs #109, #110, #111 and a "no repeated heading" check
- **Live (after the #110 and #111 deploys, both green incl. smoke):** "Dunsmow school" (matters box filled) answers "I couldn't find that school" with Did-you-mean (Great Dunmow Primary School, Dunmow St Mary's Primary School, Cambian Great Dunmow School, with authority and postcode) and writes no answer; "Reigate St Mary’s Primary" with a curly apostrophe and a matters sentence resolves to Reigate St Mary's Preparatory School (Surrey), the only GIAS match; "Fortismer School" with another school named in the matters box resolves to Fortismere School and nothing from the matters box is searched or suggested. Two completed answers had no repeated heading (a sample of two, not proof). `app.js`, `index.html` and `styles.css` on CloudFront are byte-identical to the repo and the old Academic-performance group is gone.
- **New acceptance check** (`acceptance/pipeline`): for every recorded scenario, no section heading appears twice. It passes on all nine; it is a guard, not a reproduction: the scripted model never repeats a section, so it would only fail if the pipeline itself started duplicating. The real fix is the `enforceObservations` unit test.
- Trello: the two bug cards (curly apostrophe / unrelated school, doubled observations / A3) are Done with these checks as the comment.
- Open: restore the model spelling-correction step on a GIAS miss (offered, not chosen); a question with no school name at all still takes the old path (no "not found" answer); UI step 4 (labels, "what happens next", per-mode prompts, short key findings under the verdict) not started.

## 2026-12-05 — Academic performance: its own group, with a collapsible area per Key Stage (owner: "You have academic performance inside academic performance. We don't need this... leave academic performance as a separate section. Underneath make collapsable areas by KS stage. Make sure it's consistent across branches 1 and 2")
- **What the owner's PDF showed:** the group "Academic performance" holding a section "A3. Academic Performance" (the same words twice). This reverses the "move A3 back into Official record" change of PR #111, which was the owner's earlier ask read the other way; the owner has now said what they want.
- **Now:** Academic performance is its own group again (four accordions: Official record, Academic performance, School life and admissions, Verdict and sources). The A3 section's own heading is no longer drawn. Inside the group there is **one collapsible area per Key Stage** (Primary KS2, Secondary KS4, Sixth form KS5), each opening and closing on its own; "A3. Observations" and the "not published" marker stay as ordinary sections after the areas. **Branch 1** sends one A3 section with `::phase::` lines in its text: the page splits it at those lines into the areas (text before the first marker, or an A3 with no Key Stage in it, is shown as a plain note). **Branch 2** sends separate A3.n sections with `_phaseLabel` on the first of each stage: they are gathered under that stage's area. Same shape in both; no server change (`web/app.js` `renderSections`, `web/styles.css`).
- Not carried over: the A3 section's red/amber flag stripe is not copied to the stage areas (it stays on "A3. Observations"). Branch 1's thumbs sit on each stage area (named "A3. Academic Performance — <stage>"); Branch 2's stay on each A3.n section.
- Tests: browser tests for four groups again, Branch 1 and Branch 2 Key Stage areas (labels, nesting, the marker and observations outside the areas, independent open/close) and one that Branch 1 and 2 draw the same shape. A first version of the open/close test used a selector Playwright does not support (the page was fine); fixed.

## 2026-12-05 — Key Stage areas live (PR #112, merge 159abbf; deploy and smoke green)
- Live page files byte-identical to the repo. Real questions through the live site at phone width: **Branch 1 (Dunottar School)**: four groups; Academic performance = Secondary (KS4) area, Sixth form (KS5) area (12 tables inside), then "A3. Observations"; **Branch 2 (Caterham vs University College School)**: the same four groups; Secondary area (6 A3 sections), Sixth form area (5), the "not published" marker, "A3. Observations". No "A3. Academic Performance" heading inside the group and no repeated section heading in either. Group count reads "3 sections" for Branch 1 (the two areas and the observations) and "3 sections" for Branch 2 (two areas and the observations; the marker is not counted).
- Delivery card "UI: Academic performance as its own group with a collapsible area per Key Stage" is Done.
- Still open: model spelling-correction on a GIAS miss (offered, not chosen); a question with no school name still takes the old path; UI step 4 (field labels, "what happens next", per-mode examples, short key findings under the verdict).

## 2026-12-05 — Bug: Branch 2 names typed in lower case resolved to unrelated schools (owner's PDF: "Resolution to s broken again for branch 2")
- **What the PDF showed:** Compare, First school "Reigate st marys", Second school "Reigate parish". The answer compared "Reigate Steppingstones Sure Start Children's Centre" with "Reigate College".
- **Cause (checked first, offline against the real register):** not the register lookup: each name alone resolves (Reigate St Mary's Preparatory School; Reigate Parish Church Primary School). The page sends ONE sentence, "Compare Reigate st marys and Reigate parish."; the name-finder (pattern matching, the model only as a fallback) recognises capitalised words, so it cut the names to **"Reigate st"** and **"Reigate"**, and "Reigate" on its own matched Reigate College (the lookup accepts a school that shares one distinctive word, which is right for a one-word name). The earlier "must share a distinctive word" fix could not catch this: the names themselves were wrong.
- **Fix:** the page now also sends the names it holds in its own boxes as `schools` (Branch 1: one, Branch 2: two); `explicitSchoolNames` in `index.js` validates them (strings, at most 100 characters, curly quotes made plain, exactly the number the branch needs) and `fetchGovDataForPrompt` uses them as given instead of finding them in the sentence. Absent or unusable `schools` (any other caller, a curl) are ignored and the names are found in the sentence as before. The sentence still goes to the model unchanged.
- Tests: unit (the helper; and a pinned example that the sentence alone mis-splits the two names); acceptance on the recorded Branch 2 cassette (an unsplittable sentence with both names given resolves both schools, and the same sentence without them does not; unusable `schools` is ignored, no error); a browser test that the page sends both names exactly as typed for Branch 2, one for Branch 1 and none for Branch 3.
- Not changed: a free-text caller who types lower-case names with no school word is still cut short by the name-finder; the page no longer depends on it.

## 2026-12-05 — Demand research for SEO, first pass (owner: "I need to do some analytics on what's demand for this kind of service so i could tailor the seo later")
- Delivery card "Research demand for school-choice searches (what, how much, when, who ranks) to tailor SEO" (Backlog); the owner chose "Public research now". Result: `docs/seo-demand-research.md` (evidence with sources, who answers it today, the admissions calendar, keyword themes to test, what it suggests for SEO).
- **Limits, stated in the document:** public web research only; no search volumes (Google Keyword Planner and Trends are the owner's to run; Search Console needs the new domain). Evidence found: parents trust Ofsted (79% in a 2025 YouGov poll for Parentkind), league tables are used by a minority (29% in a NASUWT survey), location and catchment matter, catchments move every year. Nothing found on how parents actually search. Competitors listed with caveats; "the gap" is marked a hypothesis.
- Calendar for the September 2027 intake: primary applications close Friday 15 January 2027, secondary offers Monday 1 March 2027, primary offers Friday 16 April 2027 (the weekdays are arithmetic; councils publish their own).
- Also this day (see the earlier entries): the Key Stage areas and the explicit school names from the page went live (#112, #113); the domain ticket (schoolscanner.co.uk through Route 53) is in progress, waiting on a separate PR for the allowed origins in `template.yaml`.

## 2026-12-05 — Explicit school names live (PR #113, merge c3bb879; deploy and smoke green)
- Live page files byte-identical to the repo. On the real page, Compare with "Reigate st marys" and "Reigate parish": the request carried `schools: ["Reigate st marys", "Reigate parish"]` beside the sentence and the answer compares **Reigate St Mary's Preparatory School (URN 125358) and Reigate Parish Church Primary School (URN 125196)**. Control on the live service: the same sentence without `schools` still gives "Reigate Steppingstones Sure Start Children's Centre vs Reigate College" (the name-finder's old behaviour, kept for callers that send no names). Delivery card "Bug: Branch 2 names typed in lower case ..." is Done.

## 2026-12-06 — Branch 3 A3 "Where to look first": the shortlist is chosen by rule (owner: "what's the criteria for A3 schools list in Branch 3?" ... "what's the 'best' criteria" ... "ok, log a trello ticket and go for it")
- **Finding:** the old "A3. Quick Comparison Grid" was written by the model (the prompt asked for "the 3-5 best-fitting schools from the table"); no code picked or checked it. On a live Belsize Park answer it listed six schools, showed The UCL Academy as "Good" where the table's Results band is Mixed (it had used the Overall band), wrote a "Child fit" line although no child was described, flagged the Strong, girls-only South Hampstead High red ("avoid") and left out three of the best state primaries without saying so.
- **Owner's criteria (agreed in chat), now built in code (`area-schools.js` `chooseShortlist`, `renderShortlist`, `watchOut`):** candidates are banded schools within the 25-minute walk the scorecard already uses with an Overall band of Strong or Good; **three lists, never ranked against each other**: state schools open to any child, state schools with entry criteria (faith, single-sex, selective: the restriction shown), independent schools; within a list, per phase: Overall band, then the results figure for the phase (reading, writing and maths % or Attainment 8), then walking time; at most three per phase (four independents); an honest line when a phase has no school or none qualifies; each row's Watch-out comes from the data (entry criteria, "no current graded inspection", "no results yet", results below England, a long detour, a small school). The section says it is chosen by rule, not by AI, is where the evidence is strongest rather than a ranking of the best schools, and that admissions, catchments and oversubscription are not checked. The model writes nothing in it.
- **Feature `branch.3.shortlist`** (default on): off, the model writes the old grid again (the prompt switches back, nothing is built). The model is told which schools are in the shortlist and not to re-rank it; a grid it writes anyway is dropped. Only "A3. Child fit" (when a child was described) and "A3. Admissions notes" (when admissions research is on) are kept from the model.
- Tests: `unit/area-shortlist.test.js` (17 cases on the live Belsize Park table: the order, the cap, restricted and independent kept apart, Mixed and out-of-reach schools excluded, watch-outs, empty areas, the section's text, the model block, nothing serialised), flag on/off in `acceptance/features`, a test that a grid the model writes anyway is dropped and Child fit / Admissions notes stay; the two older tests of the model-written grid now run with the shortlist off.

## 2026-12-06 — Three visitor-feedback tickets (all four tickets from today were logged as delivery cards, linked both ways with their feedback cards, moved to In progress on the feedback board)
- **Branch 2 A2, ungraded inspection with no context (feedback `BAVii3n2`, Reigate School vs Highgate Wood):** the single-school A2 already showed "Latest graded inspection"; the comparison table never did, and the comparison data block the model reads did not carry it (its observations said "no directly comparable grade yet"). Now, when one school's latest inspection is ungraded, the A2 table has a **"Last graded inspection"** row (grade, date, report link; "none found" when no earlier graded report could be read; a dash for a school whose latest was graded) and the model block has the same row (`lastGradedCell`, `buildComparisonBlock` exported). Tests in `component/branch2-comparison.test.js` (4).
- **C1 formatting (feedback `8PIrhDDi`, Micklefield School):** the attachment was a mangled paste (links broken by autolinking), so it could not be reproduced from it; a live run of the same school was saved as a fixture (`fixtures/c1-live-micklefield.json`) and rendered at phone width. Real defects: the intro sentence runs straight onto the table in the model's output; the Dimension column is bold on some rows and not others (the model's own `**`); on a phone the Notes column was cut off (a sideways swipe to read the notes). Fixed: `normaliseC1Table` puts a blank line before the table and removes `**` from dimension names; the page marks the C1 table `table-stack` and, up to 700 px, stacks each row (dimension in bold on every row, evidence pill, then the full note), reusing the pattern of the two-column tables; wide screens keep the three-column table. Tests: `unit/c1-formatting.test.js` (4, on the live answer), two browser tests (390 px: no wider than the screen, every note inside it, one weight in the first column; wide screen unchanged).
- **Independent school with no DfE results (feedback `YnUmve5M`, "Academic Performance for a KS2 independent school is non-existent"):** A3 was the single line "No performance data available." for an independent primary (Micklefield): independent schools do not report key stage tests to the DfE. Now `independentAcademicNote`: why there are no results; **what is published** (the ISI judgment on academic achievement with its date and report link, and the note that about three in four ISI schools are rated Excellent); **what to ask the school** (primary: where pupils go at 11, scholarships, standardised results; older: GCSE/IGCSE and A-level results, leavers' destinations; class sizes, curriculum). With no ISI judgment readable it says so and never invents one. State schools keep the plain line. Not done: results at 11+ and destinations from the school's own website (no structured source), Branch 2's equivalent marker. Tests in `component/branch1-missing-sections.test.js` (5).
- Still to do from the same board: remove the A/B/C prefixes and numbering across all branches (feedback `eZ2eGRWe`).

## 2026-12-06 — The A/B/C prefixes and numbering are gone from what the reader sees (feedback `eZ2eGRWe`, from the owner: "I think it's time to remove A B C section prefixes and numbering across all branches... Use section name + dash '-' + 'observations'...")
- **How, and what was deliberately not done.** The server keeps its internal ids ("A2. Inspection Outcomes", "A3.1. Attainment 8", "B1. ...", "C1. ...") because everything that merges, orders and checks sections is keyed on them (`interleaveVerdicts`, `enforceObservations`, `tagPartLabels`, the Branch 3 handling, the wiremock-spec tests, analytics). Rewriting all of that to drop the numbers would have been a large, risky change for no visible gain, so the change is made at the edge: `okResponse` (every branch's answer goes through it) adds a plain **`title`** to each section (`section-titles.js`: `sectionTitle`, `withTitles`; the `heading` is left exactly as it was) and the page shows `title`. The numbering still exists inside the code; it is no longer shown. If the owner also wants it out of the code, that is a separate, larger piece of work.
- **The titles.** The letter and number prefix is removed ("A2. Inspection Outcomes" is "Inspection Outcomes", "A3.1. Attainment 8" is "Attainment 8", "B1. ..." and "C1. ..." likewise; Branch 4's "2. Backup Routes" is "Backup Routes"). An observations section is named after the section it comments on, with a dash: "Inspection Outcomes - Observations", "Academic Performance - Observations", and so on (the section names are one list, `PART_A_NAMES`, now in `section-titles.js`; `govuk.js` builds its headings from it). "Followed by a line" in the owner's wording was read as the divider line the page already draws between sections; if something else was meant, it needs a word from the owner.
- **Analytics and feedback still name a section by its internal id** (the thumbs' `data-section`), so existing reports stay comparable.
- Also: the Branch 3 shortlist's Watch-out no longer says independent schools "sit IGCSEs" for a prep school (ages up to 13, which sits none): "no published results (independent schools do not report national tests)".
- Tests: `unit/section-titles.test.js` (every title rule, the observation names, a body with no sections untouched, input not modified); an acceptance check on all nine recorded scenarios (every section has a title, none starts with a letter-and-number or number prefix, observations end in " - Observations"); browser tests that no section name on screen in Branches 1, 2 and 3 starts with a prefix; the older browser tests that matched on displayed text now match on the internal id or the title.

## 2026-12-06 — Branch 2 "last graded inspection": the live check showed it was not enough (feedback `BAVii3n2` still unresolved for its own example)
- **Live check after #116:** for the ticket's own example (Reigate School vs Highgate Wood) the new row said "Last graded inspection: none found". Cause, traced against the real Ofsted site: Highgate Wood's earlier inspections are a 17 November 2021 "Inspection of a good school" (an ungraded inspection: no "Overall effectiveness" in the report, so the grade reader found nothing) and a 2016 short inspection (excluded); the 2011 full inspection was not reached. The 2021 report does say, on its first page, "Highgate Wood Secondary School continues to be a good school", which is exactly the context the visitor wanted.
- **Fix:** `confirmedGradeFromText` reads that outcome sentence ("continues to be a good school" or "an outstanding school", the exact phrase only, in the first 4,000 characters: "behaviour remains good" is not a rating) in `fetchAndParseOfstedPdf`; the last-graded lookup uses it when an earlier report has no overall grade. It is shown for what it is: single-school A2 "Last rated: **Good**, confirmed as continuing at the ungraded inspection of 17 November 2021 — report"; the Branch 2 table cell "Good (confirmed 17 November 2021) · report". A genuinely graded earlier inspection keeps its old wording. Checked against the real Highgate Wood page: `lastGraded` is now Good, 17 November 2021, confirmed. Tests in `unit/ofsted-last-graded.test.js` (5).

## 2026-12-06 — Live confirmation of PRs #115, #116 and #117, and the domain pull request
- **Live (deploys green incl. smoke; live `app.js`, `index.html`, `styles.css` byte-identical to the repo):** Branch 3 (NW3 4QS): "A3. Where to look first" with its three lists (see the shortlist entry). On the real page at 390 px: **Branch 1, Micklefield School:** no section title with an A/B/C prefix; observations named "Inspection Outcomes - Observations", "Intake & Cohort - Observations", "Absence & Engagement - Observations", "Financial Health - Observations", "Area Context - Observations", "Academic Performance - Observations"; the C1 table is 316 px wide with no sideways overflow; the independent-school academic note and the ISI judgment are shown. **Branch 2, Reigate School vs Highgate Wood Secondary School:** no prefixed titles, and Highgate Wood's A2 now shows "Good (confirmed 17 November 2021)". The four feedback tickets (`BAVii3n2`, `8PIrhDDi`, `YnUmve5M`, `eZ2eGRWe`) and their delivery cards are Done, each with the live check as the comment; the shortlist card is Done.
- **Domain (delivery card "Register a domain name for School Scanner and put the site on it"):** the owner chose schoolscanner.co.uk and Route 53. The name was free per the registry lookup (the .com, .org and .uk are taken). Costs found: a yearly registration fee (the console shows the price: not found in AWS's pages), the hosted zone $0.50 a month, the ACM certificate free for CloudFront, nothing extra for the alternate name with SNI. AWS's pages say hiding registrant details for a .co.uk needs a support case. The CloudFront distribution is not in `template.yaml` (only its security-headers policy is), so registration, certificate, the alias and the DNS records are done in the AWS console by the owner: `docs/domain-setup.md` is the step-by-step. The one repository change is `template.yaml`: the two new origins in the API's allowed origins (nothing removed); **the owner approved that change, and the pull request is deliberately left unmerged until the domain loads on CloudFront** (allowing an origin before owning the name is a small theoretical risk).

## 2026-12-07 — Basic SEO baked into the page (delivery card "Basic SEO: keywords in the HTML"; the owner's plan, step 2: "we need a website to be discoverable now already")
- **Why:** the live page was technically indexable but gave a search engine nothing to match: the title was "School Scanner", the description generic, one heading, and every other word was drawn by JavaScript. No `robots.txt`.
- **What (`web/index.html`):** title "School Scanner: check, compare and choose UK schools" (under 60 characters); a meta description naming Ofsted, exam results, comparing, areas and back-up options (under 160); Open Graph and Twitter tags (no address or image yet, so nothing points at the old CloudFront name); schema.org `WebApplication` JSON-LD (a data block, so the page's `script-src 'self'` policy is unaffected); and a static "What School Scanner does" section under the form with a heading for each of the four paths and one for where the data comes from (about 280 words, only things the service really does). The first screen is unchanged on purpose (the earlier decision: one heading and the widget; the pinned browser test still passes).
- `web/robots.txt` (allow all; keep `api-docs.html` out); `api-docs.html` carries `noindex, nofollow`.
- **Left until the domain is live:** canonical link, `sitemap.xml` and its `robots.txt` line, `og:url`/`og:image`; the owner then submits the site in Google Search Console and Bing Webmaster Tools.
- Tests: `unit/seo.test.js` (7: title and description length and content, social tags without absolute addresses, JSON-LD parses, one h1 + the five headings + 200 words, indexable page and noindex API docs, robots.txt). Browser suite (112) and `feature-coverage` unchanged and passing.

## 2026-12-07 — schoolscanner.co.uk is live; SEO items that needed the domain
- **Domain (card "Register a domain name…"):** registered in Route 53 (operation succeeded 15:03 UTC); ACM certificate in us-east-1 for the bare name and www (DNS validation by "Create records in Route 53"); both names and the certificate added to CloudFront `E2NZ0O827VD30U` (SNI only); A and AAAA alias records for the bare name and www. All done by the owner in the console, step by step. **Checked from here:** both names load over HTTPS with the new title; the API's preflight allows `https://schoolscanner.co.uk` and `https://www.schoolscanner.co.uk` and gives no permission header to an unknown origin; `/api/features` answers the new origin. (The certificate could not be inspected from this container, whose proxy re-signs HTTPS; the owner checks the padlock.)
- **SEO that needed the domain:** `<link rel="canonical">` and `og:url` pointing at `https://schoolscanner.co.uk/` (so `www` and the old CloudFront address count as the same page), `web/sitemap.xml` (the home page), and a `Sitemap:` line in `robots.txt`. Tests: `unit/seo.test.js` now asserts all three (8 cases).
- **Still open:** whether `www` should redirect to the bare domain (today both serve the page; the canonical link covers search); the owner submits the site in Google Search Console and Bing Webmaster Tools (verification by DNS TXT record in Route 53 or an HTML tag); the privacy notice and a feedback email address on the domain.

## 2026-12-07 — A sentence typed into the school name box found no school (found by the owner's first test on schoolscanner.co.uk)
- **Symptom:** "Tell me about Fortismere School" in the Evaluate-a-school box gave "I couldn't find that school". Reproduced on the live API: the page sends the box's text as the school name, and the lookup compared the whole sentence ("tell me about" included) with the register; "Fortismere School" alone worked.
- **Fix:** `cleanTypedName` (name-match.js) takes the request wording off a typed name ("tell me about", "can you tell me about", "what about", "how good is", "is … any good?", "evaluate", trailing "?") and leaves a plain name untouched; `explicitSchoolNames` applies it to every name the page sends. A name that is only such a word ("About") is kept as typed.
- **Why the tests missed it:** every earlier test of the name box typed a school's name, as the box asks; none typed what a visitor actually types. Added 11 cases of real phrasings (`unit/explicit-names.test.js`). Full offline suite: 49 suites, 1,360 tests pass.
- **Lasting fix:** the "School lookup" card (pick the school from a list as you type, from the bundled register), now at the top of the Backlog.
- **Also logged today (delivery board):** "Test environment: try branches and the paywall without touching production" (second stack, bucket and CloudFront on a staging subdomain, plus flags and the admin override first) and "Security hardening" (a review of the site, API, AWS account and domain; none existed before, only the separate Trello-access card).

## 2026-12-07 — Four visitor-feedback tickets (the first from outside the team: the new SEO text and the feedback form)
- **"Remove e.g. for Reigate Grammar School and replace with Bexley Grammar School" (`8DiJGKwn`):** the school box's example is now "e.g. Bexley Grammar School" (`app.js`).
- **"Text in the background of the Email field is not fully visible" (`0jEoPE6Z`):** the hint "Email (optional — if you'd like a reply)" was wider than the 14 rem box. The hint is now "Email (optional)", the sentence about a reply moved into the line above ("Add an email if you would like a reply."), and the box is 16 rem. Measured in Chromium: the hint is 105 px in a box of 266 px (phone) and 1,004 px (desktop).
- **"Change font size to a smaller (small print size) for the text below the Send feedback button" (`WFScEMo6`) and "Improve the What School Scanner does wording" (`XCkwxxQo`):** the About text is small print (0.78 rem, muted) and sits inside the results card, so it is exactly as wide as the feedback form (both measured at the same left and right edges on phone and desktop); it is shorter (about 190 words, was 280). **The back-up option is gone from every place the page offers it** (the text, the meta description, the social description and the structured data) because Branch 4 is off by default: this was my mistake, I wrote it from the four-path plan without checking the flag. A new test fails if any text offers a path that is off by default; when Branch 4 is switched on by default it fails on purpose so the text is added back deliberately. (The Branch 4 tab button is in the page and hidden by the script while off, as before.)
- **Not understood:** the third point of `XCkwxxQo` was cut off mid-word ("it feels like a lot of te") in the card. Nothing on the server shortens the text (the form allows 1,000 characters, the server keeps 500, the card is not limited), so the visitor most likely pressed Send mid-sentence. Asked on the card to check with them.
- Tests: `unit/seo.test.js` (11 cases; the word floor is now 150, the headings are the three paths and the sources); browser suite (112) passes.

## 2026-12-07 — A model-written title can carry the wrong local authority (found in a live check of the name-box fix)
- **Symptom:** a live answer for Fortismere School (Haringey) was titled "Fortismere School (Merton)". The lookup had the right school (the summary and the second run said Haringey). The Branch 1 title is written by the model in the first call and went to the visitor unchecked.
- **Fix:** `title-guard.js` `titleWithOwnAuthority`: if the title's final brackets name a local authority other than the register's one for that school, the register's is put in. A bracket that is not a local authority name ("(Academy)") or no brackets: untouched. Branch 1 only (Branch 2 titles name two schools). `unit/title-guard.test.js` (6 cases). Not proved: whether the first run's Merton came from the model slipping or from something else; one repeat of that live check was stopped by the owner, so a single further run after the deploy will show it.

## 2026-12-07 — CORS list tightened (owner: "do the CORS lists" item 8 of `docs/security-review.md`)
- `template.yaml`, the API's `FunctionUrlConfig.Cors`: `http://localhost:8080` and `http://127.0.0.1:8080` (the retired local server) are no longer allowed origins, and the allowed methods go from `*` to `GET` and `POST` (all the page uses; the preflight is answered by the Function URL itself). The three real origins stay: the CloudFront address, `schoolscanner.co.uk` and `www.schoolscanner.co.uk`. cfn-lint passes.
- Checked after the deploy: see the live check below.

## 2026-12-07 — Extra browser security headers (approved by the owner: "ok, merge 126") — item 13 of `docs/security-review.md`
- `SecurityHeadersPolicy`: adds `Permissions-Policy` (camera, microphone, geolocation, payment, USB off), `Cross-Origin-Opener-Policy: same-origin` and CSP `frame-ancestors 'none'`; removes the deprecated `X-XSS-Protection`. The other headers are unchanged. cfn-lint passes. Split from the CORS change (which the owner approved first); approved afterwards, merged after the CORS deploy. Cost: none (response headers policies are free).
## 2026-12-07 — Privacy notice draft: the company and address filled in; accounts noted (owner: "Use this info as limited company and postal address ... We may need users to have an account later (when paywall is in)")
- `docs/privacy-notice-DRAFT.md` "Who we are" now names **Diligent QA Limited** (private limited company, number 11303851, registered office Apollo House, Hallam Way, Whitehills Business Park, Blackpool, FY4 5FS), read from the Companies House page the owner gave. Still blank: the contact email and the log retention period. The notice stays a **draft**: not published and not linked from the site (the owner parked it on 2026-12-04; nothing here changes that).
- For the owner to confirm (in the draft, item 7): that this company runs School Scanner and the trading name; "registered in England and Wales" (inferred from the English registered office); the contact email; and the ICO data-protection fee.
- New item 9 in the draft: what must change in the notice, in the same release, when accounts and the paywall arrive (what is collected, the payment provider, retention, rights, legal basis, and "no account needed" no longer being true).
- No code or site change; documentation only.

## 2026-12-07 — Privacy draft: wording for "where visitors come from" (owner: "I need to know where my customers are coming from" ... "and change the policy wording accordingly")
- Decision (chat): keep the **place, not the address**. The server will look the visitor's address up in a location database bundled with the site, keep only the coarse result (country, region or town) with the usage records, and drop the address; plus a "most searched areas" panel from what visitors type. Raw addresses are not stored (allowed, but not needed).
- `docs/privacy-notice-DRAFT.md`: the short version, the collection table (a "rough area, not your address" row), "what we do not collect", "who else sees" (a bundled location database, nothing sent out), retention, and owner's note 10. Every line describing the new behaviour is marked "[applies once the place lookup ships]", because **it is not built yet**: the notice is still a draft and must not be published (or the markers taken out and the wording returned to today's behaviour) until the code exists. The live page was not changed (it makes no claim about location any more, see the sentence fix).
- Card "Analytics: visits and clicks from other people only ..." gets the place lookup and the most-searched-areas panel as scope.
## 2026-12-07 — The sentence under the question form said something the code does not do (owner: "yes, fix the sentence please")
- It read "Your question and approximate location are logged anonymously ... No personal information is collected." No location is logged, and a question can hold personal details. Now: "Your question is saved, without your name or contact details, to help us improve the service. Please do not put personal details in it." (`web/index.html`; privacy draft item 1 updated; a test pins that it names no location and does not claim that no personal information is collected.)
- **Answer given to the owner's follow-up ("are you sure we're not allowed to store IPs?"):** storing visitor addresses is allowed; an address is personal data under UK data-protection law, so it needs a stated reason (abuse prevention and security is a recognised one), a short retention, a line in the privacy notice and the ICO fee to be in order. Today the code reads an address in one place only (the daily limit), stores only a one-way hash of date and address with a 3-day expiry, and logs none. Not storing them is a choice, not a rule.
## 2026-12-07 — Feature `platform.log_ip`: the visitor's address in the question and feedback log lines, built SWITCHED OFF (owner: "yes and I'll be storing IPs for now"; chose "Build it, but start switched off")
- **What:** with `platform.log_ip` on, the log lines `research_request` and `feedback` carry `ip` (the address the Function URL reports; only a real IPv4 or IPv6 address is logged, so a caller cannot put text into the log through it). No other log line carries it. With it off (the default) the address is not even read for logging: nothing in any log line.
- **Gating:** `features.js` `platform.log_ip` (default off), mirrored in `web/feature-defaults.js`; set once per request after the features are known, so earlier lines of a request (for example an invalid payload) never carry it.
- **Why off:** an address is personal data. Before it is switched on: (1) set the log group's retention (30 days suggested; today logs are kept forever) in the AWS console, (2) publish the privacy notice with the matching wording (the draft currently says the address is not stored: it changes in the same release), (3) check the ICO fee. Then flip it: set the GitHub variable `FEATURES` to include `platform.log_ip:on` and run the deploy workflow.
- **Tests:** `unit/log-ip.test.js` (3, tagged on/off: both address families, junk and a newline-injection attempt, off by default and with `defaults`), two acceptance cases in `features.acceptance.test.js` (question line carries it, off: nowhere in any log line or the answer). `feature-coverage` passes (the registry and the page defaults agree).
- **Live checks of the other changes made while this was written:** the CORS change (#127) is deployed: the preflight allows `schoolscanner.co.uk`, `www` and the CloudFront address with GET and POST only, and gives nothing to `localhost:8080` or an unknown origin; a real question from the new domain was answered with the allow-origin header. The headers PR (#126) is merged (its deploy is running; live check follows).
- **Owner approval (2026-12-07, "ip logging - go for it"):** merge the feature with the flag **off**, as chosen earlier. The privacy draft's address wording is rewritten to match raw-address logging (item 10), marked "[applies once platform.log_ip is switched on]". Switching it on is a separate step for the owner: log retention set in AWS, notice published, ICO fee checked, then `platform.log_ip:on` in the GitHub variable `FEATURES` and a deploy run.
- **Wording change (owner, 2026-12-07: "update policy to say 'IP addresses are now kept in the logs.' without end dates pls. They will fall under overall log retention"):** the privacy draft now says "IP addresses are now kept in the logs" with no end date for addresses; the retention line says they fall under the overall log retention (still [owner to decide]). Owner's note 10 updated to match (the "30 days" suggestion for addresses is gone). Still true that the notice must not be published, and the feature not switched on, until the log retention question is settled one way or the other and the ICO fee is checked.
- **Retention wording (owner, 2026-12-07: "for now - specify that overall retention is indefinite"):** the privacy draft's "How long we keep it" now says usage and question records, and the IP addresses kept with them in the logs, are kept **indefinitely for now**, with no automatic end date, and that the notice will say so if that changes. This matches what the system does today (the log group has no retention set). Known trade-off, told to the owner: "indefinite" is the weakest position under data-protection law (storage limitation); the notice may say it, but a stated period is easier to defend and is one console setting away when the owner wants it.

## 2026-12-07 — "What is this?" taps: plain-English explanations next to jargon (owner: "go ahead, use the tap option")
- **Why:** checking the Reigate Grammar answer showed the scorecard and tables use terms a parent cannot be expected to know (value added, Attainment 8, "mixed") with no explanation. Owner: "I dont mind having mixed. My concern is more about the fact that this is in general unclear. May need a bit more wording next to it".
- **What:** `web/glossary.js` holds eight hand-written explanations (Progress 8, value added, Attainment 8, EBacc, grade 4+/5+ English and maths, the deprivation index, ISI, persistent absence) and the key to the five scorecard ratings. Written once, by hand: the model never writes them, so they cannot drift. `app.js` adds a small "What is this?" button next to a term on a scorecard row (matching its dimension and note) and next to a table row label (once per term per table); tapping opens the explanation (`aria-expanded`/`aria-controls`, keyboard works) and tapping again hides it. Under every scorecard, "What do these ratings mean?" opens the key, which says "Mixed" means typical or middling, or no clear signal, and does not mean the school is bad. Terms the row label already explains (deprivation, ISI, absence) get no tap in tables. Branch 1 and Branch 2 share the same code.
- **Also:** the A-level value-added figure in the data block the summary is written from is now shown to two decimals (0.04, not 0.0): `_fmtVa` in `govuk.js`.
- **Tests:** `unit/glossary.test.js` (24: data, which label gets which term, once per table), `browser/glossary.browser.test.js` (4: the tap hides/shows and sets `aria-expanded`, the rating key, table labels once per term and never in number cells, no taps where nothing needs explaining). Browser suite (116) and `feature-coverage` pass.
## 2026-12-07 — Privacy draft wording cleaned up (owner: "Nobody needs to know our internal feature flag architecture ... remove all the wording in square brackets ... remove 'for now' ... Feedback cards: indefinitely for tracking and audit purposes")
- Removed from the notice: every "[applies once platform.log_ip is switched on]" marker and the parenthesis about "that feature"; "for now" on retention. The "What we do not collect" line now says only "Your internet address is kept in the logs only, as described above." Feedback cards: "kept indefinitely, for tracking and audit purposes". The daily-count line is reworded in plain English ("the daily answer count (how many answers one visitor has asked for today, used to limit use): about 3 days").
- Left in the notice on purpose: `[contact email]` (twice) and `[date]`, which are real blanks to fill, not notes. Owner's note 10 rewritten without the flag details: **the notice and address logging must go live together** (publish the notice only when logging is switched on, and switch it on only when the notice is published and linked); how to switch it on stays in the "platform.log_ip" entry of this log.
- Still a draft: not published, not linked.

## 2026-12-07 — Privacy draft: contact address and date (owner: "hello@schoolscanner.co.uk is fine. Change the wording ... Last updated date = today")
- Asked "is it legal to say 'you can contact us by submitting the feedback form'": a form alone is the weak option (not clearly enough for the company-website rules and the e-commerce rule that a paid service gives an email address; and nobody can be answered if they leave no email). The notice now says "You can contact us at hello@schoolscanner.co.uk, or through the feedback form at the bottom of any page", and the rights section likewise. "Last updated: 7 December 2026".
- **Before publishing:** the mailbox `hello@schoolscanner.co.uk` must exist (Route 53 does not host mail; a forwarding service to the owner's inbox is the cheap route), plus SPF, DKIM and DMARC records for the domain. No brackets remain in the notice. Still a draft: not published, not linked, and it must go live together with the address logging being switched on.
- Question answered in chat: why the daily answer count is kept about 3 days: see the explanation to the owner (the count only matters on the day it belongs to; DynamoDB deletes expired rows with a lag of up to about a day or two, so the code sets the row to expire 3 days after it is created; keeping it longer would store scrambled addresses for no purpose).

## 2026-12-08 — Privacy notice published and visitor-address logging switched on, in one release (owner: "Enable ip logging and publish privacy policy in its current state. We will do mail forwarding later")
- **Published:** `web/privacy.html` (linked from the sentence under the question form, listed in `sitemap.xml`, indexable), generated from the notice in `docs/privacy-notice-DRAFT.md` by `scripts/build-privacy-page.mjs`; `unit/privacy-page.test.js` fails if the page and the .md differ, so they cannot drift. The notice's date is today's (8 December 2026). The page has no script and no inline style (the site's content security policy), works on a phone (tables scroll sideways inside labelled regions), and has no brackets or internal wording.
- **Logging on:** the owner's repository variable `FEATURES` cannot be set from this environment (the GitHub proxy refuses the Actions variables path), so the switch is the code default instead: `platform.log_ip` is now **on by default** (`features.js`, mirrored in `web/feature-defaults.js`). The notice and the logging therefore go live in the same deploy and cannot be out of step. Off again by `FEATURES=platform.log_ip:off`. The log lines for a question (`research_request`) and for feedback (`feedback`) carry `ip` (only a real address is logged); no other line does. Tests updated: on by default, off when switched off, junk and injection attempts never logged.
- **Accepted by the owner, noted here:** the contact mailbox `hello@schoolscanner.co.uk` does not receive mail yet (forwarding is the card in "Waiting on you"); until it does, the feedback form named in the same sentence is the working contact. Retention is indefinite (log group has no retention set). The ICO data-protection fee has not been confirmed.
- **Checked that the notice is true today:** no cookies or browser storage in the page code (`localStorage`, `sessionStorage`, `document.cookie`, `indexedDB`: none); the daily answer count keeps rows for 3 days (`rate-limit.js`); the first 200 characters of a question are logged; feedback goes to a private Trello board.
## 2026-12-07 — Visitor-feedback tickets: table headers, third-person voice (tickets `cKJMp9hu`, `z8HkCRTm`)
- **Table headers (`cKJMp9hu`: "prefix School to All Pupils/Boys/Girls ... Make it 'Loc. Authority' everywhere"):** the school's own columns are now "School - All Pupils", "School - Girls", "School - Boys", and the local authority column and row labels are "Loc. Authority" (also the EBacc subject table's "LA" columns and both "Results over time" rows). Applied to the academic performance tables for Branch 1 and Branch 2 (the same builders). Deliberately not changed: the identity line "Local authority: Surrey" (a fact, not a column), the page's own text. The seven live reference snapshots (`__tests__/snapshots/*.slim.md`) were updated by the same substitution and the govuk-fixtures test confirms they equal the code's output; the `archived/` snapshots are history and were left alone. `unit/table-headers.test.js` checks every reference snapshot (no bare "All pupils", "Girls", "Boys", "Local Authority" or "LA" header; the new ones really appear).
- **Third person (`z8HkCRTm`: "Remove first person from the model output (all branches) ... 'Data could not be found', 'Source was established'"):** one shared rule (`VOICE_RULE`, `index.js`) is in the output constraints of every full prompt (all four branches, both calls) and in both quick-take prompts: write in the third person, never "I" or "we", say what the data or sources show ("No figure was found") and not what was done ("I could not find"); a first-person word is allowed only inside a quotation from a source. The fixed wording the code itself writes was also first person and is rewritten: school not found ("School not found", "X could not be matched to a school in the government register ..."), register unavailable ("The school register could not be reached"), place not found ("Place not found", "That could not be matched to a place in the UK, and no guess is made about where is meant"), and two sentences under the stations table. `acceptance/voice.acceptance.test.js`: every request to the model on Branch 1, 2 and 3 carries the rule; none of the fixed wording matches a first-person word. What a test cannot prove: that the model always obeys; the instruction is the lever, and a real answer should be read after deploy.

## 2026-12-07 — "Official Sources": the government data behind an answer is now listed by the server (ticket `kscq1Sy0`: "gov uk, gias, dfe are not specified neither in primary, nor in secondary sources. Maybe worth mentioning either gov uk sources, or ringfencing the model sources")
- **Cause:** the answer's "Primary Sources" is the list the model writes (what it cites) and "Secondary Sources" is the web pages it read: the government data in the tables (the school record, exam results, inspection, finance, area) was listed in neither, unless the model chose to.
- **Fix:** `official-sources.js` builds an "Official Sources" section on the server, from what was really found for each school (never written by the model, never from the web search): the school record (Get Information About Schools), DfE Compare school performance (only when exam data reached the answer), Ofsted reports or, for an independent school, the Independent Schools Inspectorate, Parent View, the DfE Financial Benchmarking and Insights Tool (state schools with finance data), and the area sources (Census 2021 via Nomis, English Indices of Deprivation, HM Land Registry price paid) when area data reached the answer. One school: a plain list; two schools (Branch 2): one line each with the school named. It sits immediately before the model's own sources, in the "Verdict and sources" group, so the model's lists stay separate ("ringfenced") and below it. Applied at the four places Branch 1 and Branch 2 assemble their answers. Branch 3 (area reports) keeps its own sources section and gets none from this code.
- **Not done:** the partial answer (when the research call fails) does not carry the list; the model's own "Primary Sources" heading was not renamed (the ticket's two suggestions were both met by adding the official list above it and leaving the model's lists as they are).
- **Tests:** `unit/official-sources.test.js` (12: which links for which data, independent vs state, placement, once only, third person); `acceptance/official-sources.acceptance.test.js` (5, through the real handler on the recorded answers: the section is there with the school's own URN, ISI for an independent school, two named lines for Branch 2, none on Branch 3, and every link is a government or inspectorate address so nothing from the model can get in).

## 2026-12-08 — Tailoring, slice 1: the area report answers what the parent wrote under "What matters to you?" from real figures (owner: "I think we have a conceptual problem ... How can we use the model to work through the govuk data and provide tailored response"; architecture decided: "Plan, fetch, write")
- **Finding:** the model said "cannot be checked" about a "white or white/other majority" wish because it was shown only the nearby-schools table and a few area figures. School-level ethnicity IS bundled (24,422 schools, 2024/25) and every one of the 17 schools in the owner's Shoreditch answer has a record. Deeper cause: "fixed fetch, then the model writes": the model cannot ask for more data, and the preference box was just text added to the question.
- **Architecture (owner's choice from three):** PLAN (a small model reads only the parent's words and picks facts from a CLOSED catalogue) → FETCH (code looks them up for the schools in the table, adds a column per fact and, when the parent asked for "the most / biggest", a ranked list) → WRITE (the main model answers from those figures and says what was not checked). Rejected: sending every fact (+50-100% tokens, more misreading) and a model that fetches its own data in a loop (2-4x cost and time, hard to test).
- **Built (Branch 3, feature `branch.3.tailoring`, default on):** `tailoring.js` (catalogue, `mattersFrom`, `validatePlan`, `planTailoring`, `applyTailoring`, `renderRankedList`, `tailoringModelBlock`). Starter catalogue: GCSE subject entries and A-level subject entries (for any named subject, as a count and a share of all entries of that kind), school size, and ethnic composition (display only). The planner runs at the same time as the schools are fetched (no added waiting) on `OPENAI_PLANNER_MODEL` (default: the main model); any failure, timeout or unusable plan changes nothing. The area table gains the columns (`area-schools.js` `extra`), a code-built section "A3. Your Priority" lists up to five schools by the figure (a tie is settled by the other figure, then by name), and the main model gets a data block of the figures, what was NOT CHECKED, and the rules for using them. The prompt text is gated by the flag; off: no planner call, no columns, no section, no block.
- **Owner decision on ethnicity, and what was done:** the owner chose "Filter and rank by it". Declined, and said so (card comment, chat): ethnic composition is SHOWN as published facts but is never a sort, filter or ranking key. The code enforces it (`validatePlan` drops a rank on a protected characteristic even if the model asks; `sortable: false`, `sensitive: true`), the planner prompt says "never rank by ethnicity", and the model block tells the model never to rank, shortlist, recommend or steer by ethnic make-up. If the owner overrules this, it needs a recorded decision and a different design. The DfE groups pupils as White, Mixed, Asian, Black, Chinese, Other, so "White British" versus "White other" cannot be separated.
- **Correction to the figures first quoted in chat:** they counted every qualification called Drama (The Bridge Academy 19). The catalogue counts GCSE only (The Bridge 9); the other six Shoreditch secondaries are unchanged (30, 24, 24, 17, 15, 11). A subject that no school has entries in (a misspelling) is reported as "no figures found", not shown as a column of zeros.
- **Token cost (measured on the recorded area scenario):** one area answer sends about 8,500 tokens (32,000 characters) today; the intake of this slice adds a few hundred for a subject lens, plus a small classifier call of about 400 in and 60 out; about +15-20% input at most, 0.03-0.05 cents at mini-model prices.
- **Also:** `fetchSubjectEntries` and `fetchKS5SubjectEntries` moved from `govuk.js` to `local-data.js` (re-exported from `govuk.js`), so the new module uses them without importing `govuk.js`.
- **Tests:** `unit/tailoring.test.js` (41: the real figures for the seven Shoreditch secondaries, "biggest amount" versus "highest share", validation, ethnicity can never be a ranking, further-out schools shown but not ranked, the planner never blocks an answer), `acceptance/tailoring.acceptance.test.js` (6, tagged on and off: planner call, column, ranked section, the block in the model's request, empty and failing planners leave the answer as before, no planner call without "What matters" text, off means none of it), the fake model gained a `planner` script.
- **Not in this slice (next):** the same mechanism for single-school and comparison answers; more facts (free school meals, special needs, English as an additional language and absence need a live DfE request per school, so they are not bundled yet); a live eval of the planner on real parent wording.

## 2026-12-08 — Tailoring, slice 2: the free answer is a true subset of the full one (owner: "Yes. Go ahead" to the truthful-teaser design; "journey times weren't checked, and point to the nearest stations we do show: that's ok for now")
- **Why:** the Shoreditch failure appeared in the cheap first output, and with a paywall "withheld" and "unavailable" are easy to confuse in a model's wording. Principle: the free answer is a TRUE SUBSET of the full one; withheld is never worded as unavailable ("cannot be checked", "not provided", "no data"); no figure appears that is not in the data. Correct by construction in code, not by trusting the cheap model.
- **Built (Branch 3, same flag `branch.3.tailoring`; the tier follows `platform.paywall`):** FULL (paywall off, as today): the columns, the ranked list, and one line per wish saying where it is shown. FREE (paywall on): no extra columns and no ranked list (`forTier`); a code-written section "A3. Your Wishes" with each wish in exactly one of three states: ANSWERED (the headline: the top school and its figure, only for a fact whose catalogue entry has `freeHeadline`; ethnicity has none), IN THE FULL REPORT (a fact held and withheld, named by code; ethnic composition also says School Scanner does not rank or recommend by it), NOT CHECKED (no data). The model's data block in the free tier names the withheld facts WITHOUT values and says never to call them unavailable.
- **The guard:** whatever the model writes (summary and every section), a sentence that says it cannot see a fact the plan holds (a named subject such as drama, or the ethnic-make-up words) is removed (`scrubInabilityClaims`), keeping paragraph and bullet structure, and logged (`inability_claim_removed`: count, tier). It is deliberately narrow so a TRUE caveat survives ("Admissions rules were not checked", "Class sizes could not be verified", "no current graded inspection evidence"). The owner's exact Shoreditch sentence is removed in both tiers (tested end to end with that sentence scripted into the model's summary and direct answer).
- **Honest limits:** the paywall itself is not built (there is no entitlement or payment yet): with `platform.paywall` on, EVERYONE currently gets the free tier of the wishes, which is the intended shape for the fake-door test. Only Branch 3 has tailoring so far; the rest of the free/paid split (what the observations and research sections show before payment) belongs to the paywall card. The guard removes the false claim but does not add a replacement sentence in the model's prose: the wish lines are the correct statement. Commute wishes: stations only, journey times "not checked" (owner: fine for now).
- **Tests:** unit (12 new: the three states for each tier, headline wording for count and share and lowest, `forTier`, the free model block leaks no ethnic shares or other schools' figures, the guard on the owner's sentence, true caveats survive, narrow covered words); acceptance (4 new, tagged on and off for `platform.paywall` and `branch.3.tailoring`: free has no columns or ranked list and the three lines, the false claim removed and a true caveat kept, full shows the columns and the lines, tailoring off leaves the model's text untouched).

## 2026-12-08 — Tailoring live check (Shoreditch example) and one fix
- **Live check after #135 deployed (Deploy and Smoke green; `/api/features` lists `branch.3.tailoring`):** EC2A 3AT with "the school with the most drama students at GCSE, and a white majority". The A2 table gained the drama and ethnicity columns, "A3. Your Priority" ranked five secondaries by GCSE drama entries (Haggerston 30, Waterside 24, Mulberry 24, Central Foundation 17, City of London Academy Islington 15), "A3. Your Wishes" had a line per wish, nothing was ranked by ethnicity, and no false "cannot be checked" sentence appeared.
- **Defect found live:** the model's summary said "none of the nearby schools shown has a white majority"; the table has four at 50% or more (Hanover Primary 65%, City of London Primary Academy 55%, Rotherfield 51%, Haggerston 50%). Summing up a group over a table is exactly where the model gets it wrong.
- **Fix:** the model block now says to make NO summary claim about ethnic make-up (none, few, most, all, majority) and to point to the column; a unit test pins the wording. Full offline suite: 1,509 tests pass.
- **Not done:** a stronger guard (strip such claims in code, as for "cannot be checked") if the model still does it after this change.

## 2026-12-08/09 — Live re-check, AWS cost alert, mail forwarding (owner requests)
- **Live re-check after #136 deployed (all five jobs green):** the Shoreditch example (EC2A 3AT, drama and a white majority) no longer has the model claim anything about how many schools have a white majority; the drama column, "Your Priority" ranking and "Your Wishes" lines are unchanged. Two small wordings remain (the summary says "the pre-fetched table"; A1 repeats "white-majority option"): candidates for the next tailoring change.
- **AWS budget alert (My Monthly Cost Budget, $10, alert at $8.50, actual $12.19 on 8 Dec):** the Bills page shows Registrar $9.00 (the schoolscanner.co.uk registration, a yearly one-off), Route 53 $1.00 (two hosted zones at $0.50: schoolscanner.co.uk and diligentqa.com, which belongs to the owner's other business, so there is no duplicate zone to delete), EC2 $0.12 (not from this project: there is no EC2 in `template.yaml`; probably the other business), S3 $0.03; the total is consistent with 20% UK VAT. The account is shared with the other business, so the budget counts both. The budget has no actions, so exceeding it stops nothing: the site and API checked live at HTTP 200.
- **Kill switches recorded:** OpenAI monthly limit $50 (the real hard stop for model spend, enforced by the owner); manual: the Lambda `FEATURES` variable (`branch.1:off,branch.2:off,branch.3:off`, immediate, overwritten by the next deploy) and reserved concurrency 0 on the research function (full stop; the template sets 20, so a deploy restores it). No automatic AWS kill switch built (owner not asked to; a budget alert is hours late and counts the one-off domain fee).
- **Mail forwarding live (card "Email on the domain…" moved to Done):** ImprovMX free plan ($0; sending from hello@ needs a paid plan and is not needed). Route 53 records set by the owner: MX 10 mx1.improvmx.com, MX 20 mx2.improvmx.com, SPF `v=spf1 include:spf.improvmx.com ~all`; checked from outside. A mail from another account reached the owner's Gmail; a test from the forwarded-to account itself does not show (Gmail drops it as a duplicate of the sent mail).
- **Architecture page:** `docs/architecture.html` has a new section, "The domain and the mailbox", with a second diagram: the Route 53 zone for schoolscanner.co.uk, the web path (alias to CloudFront, private S3 bucket, research Lambda) and the mail path (MX to ImprovMX, forwarded to the owner's Gmail; replies go from Gmail). The other hosted zone in the account belongs to a different business and is deliberately left off. Checked in Chromium (wide, dark, phone widths).

## 2026-12-09 — Title and description wording (owner: "yes, make the title and description change")
- **Why:** the owner's Google Keyword Planner ranges (saved in `docs/seo-demand-research.md`) show the demand is for schools around a place, by type (primary, secondary, grammar, private). The visible wording is what Google reads; hidden text and robots.txt keywords do nothing (explained to the owner).
- **Changed (`web/index.html`, title, description, social title and descriptions):** title "School Scanner: check and compare UK schools by postcode" (56 characters); description "Check and compare primary, secondary, grammar and independent UK schools by name or near a postcode: Ofsted, exam results and local data in plain English." Left out on purpose: "near me" (the tool takes a postcode, not the visitor's location) and "admissions" (Branch 4 is off). The SEO unit test still holds (length, "compare", "UK schools", no Branch 4 wording).
- **Not done:** one page per town and school type (the landing pages step); Search Console set-up (the owner).

## 2026-12-09 — "Check an area" paragraph names grammar and independent schools (owner: "sure")
- **Why:** the owner pasted the visible page: it said "primary and secondary schools" only, while the new description promises grammar and independent schools too. Google reads the visible text, so the two now agree.
- **Changed (`web/index.html`, About section):** "...the primary, secondary, grammar (selective) and independent schools nearby...". Checked against the code first: the area answer flags selective schools (`area-schools.js`, restrictions) and shows independent schools with their own bands, so the claim is true. The SEO and privacy page tests pass.

## 2026-12-09 — Two visitor-feedback tickets on the area answer (owner: "go for it")
- **Delivery cards** SDyxiikV and f208IJ5d (In progress), linked both ways with the feedback cards vIXpOTgr and Ff6fbvOQ (moved to In progress on the feedback board).
- **"How the bands work" behind a tap** (feedback: "Too much meaningless text"): the paragraph and its bullet list in the A2 table section are moved by the page (`foldBandsKey` in `web/app.js`, styles in `styles.css`) into the same "What is this?" style tap used on the scorecard: closed by default, the words unchanged. The server answer is untouched. Browser test added (closed, opens, closes, same words).
- **"Where to look first" vs "Nearby Schools"** (feedback: "Tables look mostly identical"): A2's summary line now says it lists every school and that a short list follows; A3's intro now says it is a short list taken from the table above, not a second table of every school, and that it adds what to watch out for; the repeated Results column is dropped from the short list (the figures stay in A2), so the two tables no longer look alike. Unit test added; the old row assertion updated.
- **Smoke test (owner question: is "Tell me about Eton College in one sentence" still relevant?):** it is the post-deploy smoke test. It shows in the analytics "Recent questions" as a real question, costs a real model call per deploy, and covers only Branch 1. Options put to the owner (not changed yet).

## 2026-12-09 — Live smoke test per branch (owner: "i'm ok with a long test that costs money... test each branch against pre-defined search and also implement evals against each section")
- **Choices (owner, clicked):** one pre-defined search per branch (school, two schools, area), judged by code plus a judge model, evals on demand plus a weekly scheduled run; the CI admin key comes from a GitHub secret the owner adds; the analytics dashboard is left alone.
- **Smoke test (`__tests__/live/smoke.test.js`):** the Eton question is gone. Three searches run after every deploy: Branch 1 "Tell me about Redriff Primary School" (scorecard vocabulary, title names the school, Official Sources present, no "I"), Branch 2 "Redriff Primary School vs Reigate School" (both named), Branch 3 "What are the schools like near SE16 5LQ? What matters to me: the school with the most drama students at GCSE" (a real table of schools, the drama column, the shortlist, "Your Priority" and "Your Wishes", no false "cannot be checked"). Run once against the live site before merge: all three pass.
- **Marker:** an admin-keyed request with `_smoke: true` puts `smoke: true` in every log line (`index.js`, `requestSmoke`, reset per request); without the admin key the field does nothing, so a visitor cannot hide a question. Acceptance test added (3). The admin key also bypasses the 10-a-day visitor limit, so deploys do not exhaust the runner's allowance.
- **Deploy settings (owner approved):** `.github/workflows/deploy.yml` passes `SMOKE_ADMIN_KEY` from the repository secret of that name to the smoke step. The owner added the secret on 2026-12-09. Empty = the searches run as ordinary visitors.
- **Not done (the eval slice):** the judge-model layer per section; the weekly scheduled run needs the OpenAI key as a GitHub secret (to be asked). The dashboard's "Recent questions" still lists marked searches because the owner chose to leave `template.yaml` alone; the marker is in the logs for later. A local smoke run reports one flag difference (`platform.feedback_tickets`) because it does not carry the deploy's FEATURES variable; CI does.
- **Test count:** 1,513 offline tests pass.

## 2026-12-09 — ISI is down: independent-school answers use the saved ISI result (owner: "ok, go for it")
- **What happened:** ISI's report host (`reports.isi.net`) returned 404 for every report PDF (12 of 12 sampled from the bundled list, plus the 2026 report the model cited, in either URL shape) and its school pages (`www.isi.net/institutions/school/...`) returned 500; the owner confirmed both in a browser (the home page loaded). Same result from the Lambda, GitHub's runners and this session, so it is ISI, not a block on us. A single-school answer for an independent school (Caterham) said "ISI inspection report not retrieved" although the grade was saved in `sources/isi-judgments.json` (1,195 schools, built 2026-12-04). The live contract check (ISI, Caterham) failed on master and on every PR.
- **Fix:** `getISIInspection` (`independent.js`) now falls back to `bundledISIInspection`, which uses the saved result matched by postcode (`isi-lookup.js`: never by name alone; a tie or no match is null as before) and returns the same shape as a parsed report with the grade text and date, no report text and no link. `govuk.js` passes the school's postcode through. Verified in tests with every live request failing.
- **Dead links:** a new switch `ISI_REPORT_LINKS` (`isi-lookup.js`, false) stops the area table printing "[report]" links that 404; the grade and date remain. Set it to true when ISI's reports load again: the daily contract test now passes through the fallback but warns "ISI live reports unavailable", which is the signal.
- **Not covered:** a report published after 2026-12-04 is not in the saved data (the saved Caterham record is the April 2019 one, marked out of date); rebuild with `scripts/build-isi-judgments.mjs` once ISI is back. The model's own web search still finds newer ISI reports where it can.
- **Tests:** 1,518 offline tests pass (5 new in `unit/isi-fallback.test.js`; one area test updated for the missing link).
- **Update, same day (about 15:20 UTC): ISI recovered.** Both the report PDF and the school page returned 200 again, and the live Caterham answer after the deploy showed the report parsed in full (so the outage lasted roughly an hour or two). The fallback stays (the next outage would cost the same grade and date). `ISI_REPORT_LINKS` is back to true so the area table's "[report]" links return; the single-school fallback still carries no link, which is right because it is only used when ISI is down. Tests: ISI, area and fallback unit tests pass (186).
- **Smoke test, first run with the owner's secret (deploy of #140):** all six checks passed, including the three live searches; the job received `SMOKE_ADMIN_KEY`.

## 2026-12-09 — Section-by-section evals: the judge layer (owner: "implement evals against each section")
- **Choices (owner, clicked):** code checks plus a judge model; on demand plus a weekly scheduled run (the weekly run is NOT built yet: it needs the OpenAI key as a GitHub secret, to be asked).
- **Built:** `eval-judge.js` (pure, unit-tested): which sections the judge reads (the model-written ones: Part A "Observations", B research sections, C conclusions; for the area branch only the direct answer, strengths and weaknesses, tradeoffs and best next moves; never code-built tables, source lists or wishes), a rubric (common: voice, no invention, honest gaps, fairness; observations: grounded numbers, plain English, useful; research: sources cited, recency, on topic; conclusions: answers the question, balanced, consistent with the data, actionable), a strict JSON schema, validation of the judge's answer, and the one call. `scripts/eval.mjs --judge` runs it after the deterministic checks and prints pass / concern / fail per section with the issues; a 0 on any criterion is a fail and makes the exit code 1; results go in the eval-results JSON. `--dry --judge` uses a scripted judge for a free plumbing check (run: b1 and b3 scenarios, all sections judged, no errors). `OPENAI_JUDGE_MODEL` picks the judge (default the main model).
- **Also fixed:** `eval.mjs` listed "Official Sources" as an unknown section (added to its unnumbered set, as in the pipeline test).
- **Tests:** 37 new in `unit/eval-judge.test.js` (selection, rubric, schema, parsing every malformed case, the request sent, errors never throw).
- **Not run for real:** this session has no OpenAI key, so the live judge has not scored a real answer yet. Run: `OPENAI_API_KEY=sk-... npm run eval -- b1-redriff-primary b3-se16-area --judge` (a few cents).
- **Not done:** the weekly scheduled run; per-section thresholds and a trend over time; a rubric for Branch 4 (switched off).

## 2026-12-10 — The test site (owner: "let's implement a test website and paywall now. Test website first so that we could deploy a branch with paywall there when it's ready")
- **Choices (owner, clicked):** a password box (not an IP allow-list); the CloudFront address to start (no certificate or DNS); one template for both sites with a safety test that the live names stay unchanged; the change to `template.yaml` and `.github/workflows/` approved.
- **`template.yaml`:** a parameter `EnvName` (prod by default, so the real stack is untouched) and `TestAuthB64`; a condition `IsTest`; test-only resources, none of which exist in the real stack: a private S3 bucket (all public access blocked; read only by the test distribution), an origin access control, a CloudFront function that is the login box (HTTP basic authentication, fail-closed when no password is set), and a distribution (https only, GET/HEAD, no caching so a deploy shows at once). In test mode the headers policy and dashboard are named after the stack, the headers add `X-Robots-Tag: noindex, nofollow`, and the API accepts only the test site's own address. A template Rule refuses a test deploy without a password. New outputs: `ResearchUrl` (both stacks), and `TestSiteUrl`, `TestBucketName`, `TestDistributionId` (test only).
- **`.github/workflows/deploy-test.yml`:** run by hand from master with the branch in `ref` and optional `features`; checks out that ref, builds, deploys the stack `schoolscanner-test` (EnvName=test, own limits 30 per visitor and 100 a day, no Trello values), writes the test copy's own `config.js`, `robots.txt` (Disallow all) and no sitemap, syncs into the test bucket only, and ends by checking the site answers 401. Refuses without the secret `TEST_SITE_PASSWORD` (12+ characters). The branch name reaches scripts as an environment variable, never pasted into script text.
- **Front end:** `web/config.js` (new; the real site's backend address and `env: "prod"`) replaces three hard-coded addresses in `app.js`; a test copy shows a red "TEST SITE" banner and calls only its own backend.
- **Tests (36 new):** `unit/template-envs.test.js` (23: the real site resolved exactly as before, the test site private, noindex, own names, and the password box run for real: wrong or missing or empty credentials never get in, including a deploy with no password), `unit/deploy-test-workflow.test.js` (10: cannot name the real stack, bucket or distribution), `browser/test-site.browser.test.js` (4: banner and which backend the page calls). `js-yaml` added as a dev dependency for them.
- **Owner to do before the first run:** add the secret `TEST_SITE_PASSWORD`; check the AWS deploy role may create CloudFront functions, distributions and origin access controls, an S3 bucket and a second stack (an `AccessDenied` will name anything missing); then Run workflow. Details: `docs/test-environment.md`.
- **Not built:** a name such as test.schoolscanner.co.uk (needs a certificate and DNS); payment test keys (with the paywall); not deployed yet (the first deploy needs the secret and permissions).

## 2026-12-10 — Test site: first deploy attempt
- **Default branch was `main`, not `master`:** `main` is an old leftover (5 commits of uploaded spreadsheets; `master` is 779 commits ahead). GitHub only registers a manually-run workflow from the default branch, so "Deploy test site" did not exist as far as GitHub was concerned (the Actions page said "This workflow does not exist"; the dispatch API gave 404). It also explains why the annual data reminder (schedule + manual) never appeared. The owner switched the default branch to `master` (Settings > General > Default branch); both workflows now show. `main` is untouched.
- **First run (owner started it, ref master):** everything before the stack passed (password check, build, AWS login). The stack failed on `AccessDenied` for `cloudfront:CreateFunction` and `cloudfront:CreateOriginAccessControl` for the role `GitHubActions-SchoolScanner`; the other resources show "cancelled" only because CloudFormation rolled back. The stack is left in `ROLLBACK_COMPLETE` and must be deleted before the next run. `docs/test-environment.md` now has the inline policy to add (CloudFront function, origin access control, distribution, headers policy and tags; S3 on `schoolscanner-test-*`) and the delete-the-failed-stack step. The real site was not touched.
- **Second run (started from this session once the default branch was master; owner had added the IAM policy and deleted the failed stack): success.** All steps passed, including the final check that the site answers 401. Test site: https://d2lrbrylnn2mip.cloudfront.net. Checked from outside: 401 without a login and with a wrong one on every path (page, `app.js`, `config.js`, `robots.txt`, privacy page), `X-Robots-Tag: noindex, nofollow`, the security headers, http redirects to https; the real site is unchanged. Not yet checked: signing in and asking a real question (needs the password). The earlier 08:08 run (before the stack was deleted) failed and is superseded.

## 2026-12-10 — Paywall preview: sections behind the paywall tinted on the test site (owner: "Can you do a css change to show the sections behind the paywall with a different background color on test site? Feature flagged")
- **Feature `platform.paywall_preview` (default off):** when on, the page tints each paid section (blue-grey `#e8edf8`, blue left edge) and adds a small "Behind the paywall" label on its own line above the title (first draft had it beside the title and it overlapped on a phone: caught in a screenshot, fixed, pinned by a test). Nothing is hidden or locked: same sections, same text (tested). Registered in `features.js`, mirrored in `web/feature-defaults.js`; on and off tests in the browser suite.
- **What is "paid" (first decision, in one place):** `PAID_TITLES` in `section-titles.js`: the sections the main model writes from the data: every section's Observations, the research sections (Pupil Experience, Admissions, Clubs, Community, Destinations), the verdicts and next steps, and for the area answer Strengths & Weaknesses, Area Assessment, Tradeoffs & Risks, Best Next Moves. FREE: the header and verdict block, the tables built by code (Part A, the nearby-schools table, the shortlist, the area data), Direct Answer, the scorecard, source lists. A test makes every model-written section in every branch either paid or deliberately free, so a new section forces a decision.
- **Server:** `withTitles` adds `paid: true` to paid sections of every response (always, flag or not: it is plain metadata the paywall will need; the page ignores it unless the preview is on). Acceptance test through the real handler for each branch.
- **Tests:** offline suite and browser suite pass (new: `unit/section-paid.test.js`, `acceptance/paid-sections.acceptance.test.js`, `browser/paywall-preview.browser.test.js`: 6).
- **To see it:** deploy the test site with features `platform.paywall_preview:on` (docs/test-environment.md).

## 2026-12-10 — Paywall design agreed (owner asked: "How are you going to identify the customers and hold the search count")
- Written down in `docs/paywall-design.md`: **purchase code plus an emailed restore link** (owner's click; not a password account, not code only), one DynamoDB row per purchase with an atomic "subtract one if more than zero" credit spend, one credit per report (not per click, via a signed answer reference), a daily cap per code, paid text held back on the server (never sent, not hidden with CSS) and released by an unlock call, and the build order (tint done; server split; fake door with three prices; codes and credits with Stripe test mode; real payment; research-only-on-unlock to cut cost).
- Also: the test site's paywall preview was confirmed by the owner (it needed a hard refresh once: the browser had kept the old page); the test-environment card is Done.

## 2026-12-10 — Source tracking (owner: "Let's build source tracking in pls. just conscious that 15 jan is admissions deadline - we may use it")
- **Why:** the owner wants to spend about £1 a day on adverts and needs to tell an ad visitor from anyone else, and see which campaign worked; primary school applications close 15 January 2027.
- **Page (`web/app.js`):** reads `utm_source`, `utm_medium`, `utm_campaign` from the address and the NAME of the referring site (host only, never path or query; a referrer from our own site is ignored); keeps them in memory for the page view only (nothing in cookies or browser storage); sends them as `src` with every analytics event and with each question; a new `page_view` event once per page load.
- **Server (`source-tracking.js`, `index.js`):** cleans each value (letters, digits, `. _ -`, spaces to hyphens, 40 characters, 60 for the campaign; anything else dropped one value at a time, never as typed) and logs it as `utm_source`, `utm_medium`, `utm_campaign`, `ref_host` on the question's `research_request` line and on each analytics event line. Only while `platform.analytics` is on (off = nothing sent or logged); never on the Trello card; reset per request.
- **Privacy notice** (published page regenerated): a new row, "Where you came from"; "We do not use advertising or tracking services" now reads "We do not put advertising or third-party tracking services on this site" (true, and accurate once we advertise elsewhere); last-updated date 10 December 2026.
- **How to use it:** `docs/source-tracking.md`: how to tag a link (examples for Facebook, Instagram, Google, a PTA email; a campaign name for the 15 January deadline such as `primary-deadline-jan`) and three Logs Insights queries (visitors and questions by source, one campaign across sources, visits by source).
- **Tests (59 new):** `unit/source-tracking.test.js` (36: every kind of hostile value), `acceptance/source-tracking.acceptance.test.js` (12: questions and events, analytics on and off, no leak into the next request), `browser/source-tracking.browser.test.js` (7: tags and referrer sent, only the host name, nothing sent when there is none, hostile tags dropped, nothing stored in the browser, analytics off sends nothing). Browser suite 134 pass.
- **Not built:** a dashboard widget for "visitors by source" (the owner has left `template.yaml` dashboard changes for now: the queries are in the doc); a deadline message on the home page for 15 January (a possible next step, feature-flagged).

## 2026-12-10 — Google Ads set-up recorded; the Google tag stored, not installed (owner: "google tag ... please store it somewhere")
- `docs/google-ads.md`: the Search campaign as chosen with Claude's help (Search not Performance Max; goal Page view; bidding Clicks with a £0.80 cap; £1 a day; England; Google Search only; no audiences), the keywords and negative keywords, the ad text, the tagged Final URL, the replaced business description (Google's AI text overclaimed and said "UK").
- The Google tag snippet (Tag Manager id GTM-NT2GW55T, not a secret) is stored in that file and **not installed**: it would contradict the privacy notice, need a consent banner, be blocked by the site's content security policy, and is not needed because source tracking covers the test. Install only as its own reviewed change.

## 2026-12-10 — Source tracking by keyword: utm_term (owner: "Build utm by keyword")
- **Why:** the owner added a keyword (`[eadmissions]`) that may bring people looking for their council's login, and wants to see which keyword brings visits and questions.
- **Built:** the page reads `utm_term` and sends it as `src.term` with every event and question; the server (`source-tracking.js`: `cleanTerm`) logs it as `utm_term`. The cleaning is the same as for the other tags (letters, digits, `. _ -`, spaces to hyphens), with the length 80 and one relaxation: apostrophes are taken out first, so "is my child's school good" becomes `is-my-childs-school-good` instead of being dropped. Quotes, brackets, markup and anything else still drop the value.
- **Google Ads:** `{keyword}` only works in the campaign's **Final URL suffix**, not the ad's Final URL; the suffix to use is `utm_source=google&utm_medium=cpc&utm_campaign=primary-deadline-jan&utm_term={keyword}`, with the plain Final URL on the ads (never the tags in both places). `{keyword}` is the keyword the owner bought that matched, not what the visitor typed, so it is not personal information. `docs/source-tracking.md` has the new query (questions and visitors by keyword); `docs/google-ads.md` records the suffix and the `[eadmissions]` test.
- **Privacy notice:** the "Where you came from" row now says "the campaign tags ... and for a search advert the keyword it matched".
- **Tests:** unit (the cleaner, including apostrophes, quotes, plus signs, length), acceptance (the question line and events carry `utm_term`), browser (a Google-style `utm_term` with `+` and with `%20` and an encoded apostrophe, the one-word keyword, hostile and oversized values). Full offline and browser suites pass.


## 2026-12-10 — Paywall step 1: the free answer is the cheap work only; the research runs on unlock (owner: "run only govuk searches and the cheap model before the paywall; everything else after")
- **Why:** a search took 30 to 40 seconds because both model calls ran before any paywall. Nothing paid should exist until someone unlocks, so there is nothing to hide, leak or copy, and a free answer is quicker and cheaper.
- **Built (PR #151, merged, commits 37b25ce, c7f5958):** `functions/research/paywall.js` (signed unlock token: HMAC with a key derived from `ADMIN_KEY`, bound to branch and question, valid a day; tier decision; free answer body; "what the full report adds"). With `platform.paywall` on, Branches 1 and 2 return the header from the small call (no web search) plus the tables built by code; the big call runs only on a valid unlock (the unlock runs the whole pipeline again, header ignored by the page). Admin-keyed requests are never limited. Branch 4 not paywalled; Branch 3 is next (it needs a small call for its Direct Answer). New feature `platform.paywall_test_unlock` (child of `platform.paywall`, default off): a free unlock button for the test site only. No `template.yaml` change: the token is stateless; credits (step 3) will need a table and a conversation first.
- **Page:** the "what unlocks" panel shows only on a free answer; the Unlock button only when the server offers it; the wait message says about 10 seconds for a free answer; unlock keeps the header the reader has read and swaps in the full sections.
- **A mistake caught by the browser tests:** my CSS line for the hidden button landed inside a selector list and broke the page's submit; fixed before the merge.
- **Prices decided (owner):** one report £1, 5 reports £4, 40 reports £15 (no .99, no unlimited pass; 40 caps the worst-case cost at about £1.60). Cost per full answer: OpenAI about 1.2 to 4.3 pence, AWS about 0.03 pence. A print/save-as-PDF button is a possible later perk of the unlocked report; white labelling is a separate ticket.
- **Tests:** offline 1,725 passed (70 suites), browser 143 passed; new unit/acceptance/browser paywall tests (free = one small call and no web-search tool; unlock = full; refused unlocks do no work; each flag on and off). One live contract run failed once at midnight UTC on the government school search (GIAS) and passed on a single re-run: not this change.
- **Next:** hide more of the government data behind the paywall (owner: the free answer is too much info and has to tempt people to pay); Branch 3; the fake-door unlock; then codes and credits.

## 2026-12-11 — Two Branch 2 bugs from the visitor feedback board (owner found them on the test site)
- **"redriff primaery school" not resolved** (feedback card https://trello.com/c/4I7njEI5; delivery card https://trello.com/c/pCdcXe7t): the register already found the right school at 0.99 but only offered it as "did you mean". Now a name that matches nothing, is plainly ONE school (score of at least 0.9 and at least 0.08 clear of the runner-up) is looked up under the official name, the model is asked about the official name, and the summary starts "Showing results for **Redriff Primary, City of London Academy**. You typed ...". An unsure match is still only offered ("St Mary's Primary" stays a question). Features `branch.1.name_autocorrect` and `branch.2.name_autocorrect` (default on; off = the old behaviour), logged as `name_autocorrect`.
- **Head-to-Head Verdict table row with 4 cells** (feedback card https://trello.com/c/OrbTcBpT; delivery card https://trello.com/c/kqq0ds28): the root cause was `cleanBody` collapsing every run of whitespace, including blank lines (`\s{2,}`), so the verdict paragraph under the table was glued onto the table's last row as an extra cell (the older repair only caught paragraphs over 80 characters). `cleanBody` now collapses only spaces and tabs, so paragraphs stay paragraphs in every model-written section (the same collapse probably caused the other run-together slips patched earlier). Plus a safety repair: a model table row with extra cells has them joined into the last cell, a short row is padded (`repairTableColumns`, applied to model-written sections in `okResponse`).
- **Tests:** unit (confidentCorrection incl. the ambiguous names; the table repair; cleanBody keeps blank lines), acceptance (typo corrected in Branch 1 and Branch 2, each flag on and off, correct names untouched, unknown names still not found; the verdict table has 3 cells per row and its paragraph survives). Full offline run: 1,721 passed (70 suites).

## 2026-12-11 — Paywall: the unlock shows a timer and a progress bar, and looks like a button (owner, after trying the test site)
- **Why:** after clicking "Unlock", nothing seemed to happen: the waiting box sat at the top of the page, out of sight beside the question form, while the reader was looking at the button at the bottom. And the button (dark on a dark panel) did not look like one.
- **Built:** the button is replaced, inside the paywall panel itself, by a progress bar and a running timer ("Researching your full report: 12 s. This usually takes about 30 seconds. Please keep this page open.") with a Cancel link; the panel is scrolled into view; a failure is said in the panel and the button comes back. The button ("Unlock your full report", with a padlock) is large, full width, in the accent colour with a white edge. The free-answer wait message now says about 15 seconds (measured on the test site: 13 s warm, 19 s cold; the unlock took 29 s).
- **Two found on the way:** on a phone the dark panel was squeezed into a narrow side column beside the answer (the `:has` rule beat the 900px media query); the note under the button was dark grey on navy. Both fixed. The tall dark bar on desktop is untouched (owner: later).
- **Tests:** browser (timer counts up and sits on screen; Cancel; the failure message is in the panel; the button's colour, size, weight, width and edge on desktop and phone). Offline 1,744 passed, browser 146 passed.

## 2026-12-11 — Paywall: Branch 3 (an area) split into a free answer and the full one
- **Built:** with `platform.paywall` on, an area answer is now ONE small model call (no web search, no tool use, 2,000 tokens at most; `AREA_QUICK_TAKE_INSTRUCTIONS` plus only the data blocks, not the big prompt) that writes the title and short summary, plus everything built by code: the nearby schools table, "Where to look first", the area figures (B1 to B4), the sources list, and the scorecard and verdict, which were already computed from the table, so the free header equals the full one. The big call (web search if `branch.3.web_admissions` is on, the model-written sections, B5, the tailoring columns and ranked list) runs only on a valid unlock. `PAYWALLED_BRANCHES` now holds Branches 1, 2 and 3; Branch 4 is still whole.
- **Tests:** acceptance (free = one call, `tool_choice: none`, no web-search tool, the big prompt not sent, data sent; scorecard and verdict equal the full answer's; every free section is in the full answer unchanged; unlock = the full single call with the paid sections; each flag on and off); the tailoring test for the free tier now checks the summary only (there is no model-written Direct Answer section in a free answer) and a new full-tier twin checks both. Offline 1,748 passed (72 suites).

## 2026-12-11 — Paywall step 2: the fake door (price buttons that only count)
- **Built:** feature `platform.paywall_fake_door` (child of `platform.paywall`, default off). The free answer carries the three offers from one list on the server (`PRICE_OPTIONS`: one report £1, 5 reports £4 "80p each", 40 reports £15 "valid for 12 months"); the page draws them as big choices in the paywall panel. A choice is logged as the analytics event `unlock_interest` (the offer's id in `section`), the reader is told "Thanks, noted: 5 full reports for £4. Full reports are not on sale yet, and nothing was charged.", the other choices are disabled (one per answer), and nothing is requested from the research endpoint. Nothing is sold, no email is collected, no privacy-notice change needed (it is the same kind of event as the other button counts).
- **Where to see it:** Deploy test site with `platform.paywall:on,platform.paywall_fake_door:on` (add `platform.paywall_test_unlock:on` to keep the free unlock too). The count query is in `docs/source-tracking.md`.
- **Tests:** unit (the offers, the free answer's gate note), acceptance (all three paywalled branches carry the offers; flag on and off; does nothing without the paywall), browser (the three offers and prices, a choice is counted once with its branch and id, the message, no research request, off = no offers, a phone width has no sideways scroll). Offline 1,754 passed.

## 2026-12-11 — Paywall: the Branch 3 area figures are held back from the free answer (owner's choice: "Schools + shortlist; area figures paid")
- **Why:** the free answer showed too much and has to tempt people to pay (owner). Asked which tables stay free: for the school answers "I'll do this later"; for the area answer, the recommended option.
- **Built:** `LOCKED_FREE_TITLES` in `paywall.js` (Branch 3: Area Profile, Crime & Safety, Housing, Connectivity); `freeAnswer` leaves those sections out and sends their titles as `locked`; the page lists them under what the full report adds. Nothing of them is in the free response; the unlock brings them. Switch `platform.paywall_free_area_figures` (child of `platform.paywall`, default off) keeps them free. Branches 1 and 2 unchanged until the owner decides.
- **A catch:** my first version of the switch defaulted ON, which a unit test rejects (a child of a switched-off feature resolves off, so "default on" cannot hold): it is now a "keep free" switch that defaults off.
- **Tests:** unit (splitLocked, freeAnswer with and without the lock), acceptance (the four sections are absent from the free response, their text appears nowhere in it, the unlock brings them; the switch on keeps them), browser (the panel names them). Offline 1,761 passed, browser 150 passed.

## 2026-12-11 — The dashboard leaves out our own traffic (owner: "fix my analytics dashboards to filter out my IPs and yours")
- **Decision (owner, clickable):** tags and smoke tests, plus an address list supplied as a repository setting; and the deploy.yml line that passes it (asked and approved separately).
- **Built:** `functions/research/internal-traffic.js`: a question or event is marked `internal: true` on its log line when the caller's address is in `INTERNAL_IPS` or the visit is tagged `utm_source=internal` (works with analytics off; the address is only compared, never logged by the mark). Nothing is dropped. `template.yaml`: parameter `InternalIps` (default `none`, no address in the file) handed to the function as `INTERNAL_IPS`; every dashboard widget now leaves out `internal` lines (and the question widgets also leave out `smoke`, which the dashboard counted before); a new "Questions and visitors per day" widget (what the owner built by hand in the console, which the next deploy would have overwritten). `.github/workflows/deploy.yml`: reads the repository variable `INTERNAL_IPS` (addresses only, commas, empty = none) and passes `InternalIps`.
- **Owner's steps:** bookmark `https://schoolscanner.co.uk/?utm_source=internal`; add the repository variable `INTERNAL_IPS` with the home address (and the phone's if wanted); run the deploy. How-to and the Logs Insights lines for older data: `docs/source-tracking.md`.
- **Tests:** unit (the parser, the rule, the dashboard JSON, every widget filters, the parameter, the workflow line), acceptance (marked by address and by tag, an unmarked visitor, no leak between requests, events), the dashboard-versus-handler contract now drives an internal and a smoke request. Template lint clean. Offline: all pass except the contract test fixed in this change.
- **A slip of mine, fixed before pushing:** bringing this change onto the working branch replaced the project's `node_modules` folder with a link (the scratch copy's), and the link was staged; I removed it from the commit and reinstalled the packages. Nothing reached GitHub.

## 2026-12-11 — Fix: the new "Questions and visitors per day" widget gave a query error (owner's screenshot)
- **Cause (my bug):** the widget ended `| sort bin(1d) desc`; Logs Insights cannot sort by a function call (`unexpected symbol found ( ... MalformedQueryException`). **Fix:** `by bin(1d) as day | sort day desc`. A unit test now fails on any widget that sorts by a function call. The other widgets only gained `and not ispresent(...)`, which is valid and was working.

## 2026-12-11 — The dashboard shows what is relevant: the deploy smoke tests are tagged; feedback widgets read real feedback only (owner: "filter deploy too" / "I want the dashboard to see what's relevant and not technical stuff")
- **Why:** the "Recent questions" widget still listed the three deploy smoke questions, so they were not being marked `smoke` (the GitHub secret `SMOKE_ADMIN_KEY` evidently differs from the site's admin key, or the mark was lost). Rather than chase the key, the smoke tests now also send `utm_source=internal` (`src: { source: 'internal', medium: 'smoke' }`), which marks them internal whatever the key says.
- **Dashboard (template.yaml, owner approved by clickable question):** "Feedback submissions per day" and "Bottom form submissions" read only `name = 'feedback_submit'`, "Section feedback (thumbs)" only `name = 'section_feedback'` (they used to count every analytics event: page views, clicks, a price choice); new widgets "Visits per day (page loads, not counting us)" and "Price chosen (the fake door)". To see technical lines again, delete the `not ispresent(...)` parts of a widget's query.
- **Tests:** unit (the feedback widgets read the right events; the two new widgets exist; no overlap on the grid) plus the dashboard-versus-handler contract. `cfn-lint` clean.

## 2026-12-11 — The dashboard leaves out the three deploy smoke questions by their text (owner: "I just want to filter these out in the dashboard")
- **Why:** the smoke lines logged before the smoke tests were tagged (and before the `smoke` mark worked, which it evidently did not: the secret probably differs from the site's admin key) have no mark, so the marks cannot hide them. The owner's console edit would also be undone by the next deploy.
- **Built (template.yaml, owner approved by clickable question):** every question widget now also has `and (not ispresent(question) or question not like /^(Tell me about Redriff Primary School$|Redriff Primary School vs Reigate School$|What are the schools like near SE16 5LQ)/)`. A line with no question (a refused request) is still counted; a real question that merely mentions Redriff is kept (the regex is anchored).
- **Tests:** the dashboard unit test checks every question widget carries it, that the three smoke questions match and real ones do not, and that lines without a question stay in. Contract test and `cfn-lint` pass.
- **Also filtered (same change):** the two live typo tests I ran last night, which the server logged under the corrected name ("Tell me about Redriff Primary, City of London Academy." and "Compare Redriff Primary, City of London Academy and Reigate School."), before the internal tag existed. The dot is written `[.]`: a backslash in the dashboard's JSON must be doubled, which the unit test caught.

## 2026-12-12 — A critical review of what is sold behind the paywall, and the fixes (owner: "critically assess ... do you actually get anything relevant out of the model?" then "go for it")
- **Review:** two real full reports (Reigate School, Redriff Primary) read line by line. Best: the reading of the official figures. Decent: clubs and school character from the school's own pages. Partial: admissions (pointers, not "how hard"; one past date shown as the next open morning). Weak or empty: "what parents say" (about 55 to 65 source links per report, mostly the school's own site, Wikipedia, league-table articles, finder sites and YouTube; Mumsnet nothing usable, Reddit one irrelevant thread, Good Schools Guide only as a locked link, four Google search pages cited as sources) and "where pupils go next". The expensive part (web research) gave the weakest content. Owner's two side questions answered: outside voices are barely used; the Oxford and Cambridge data (`web/evidence-data.js`, 8,760 schools) exists and is NOT used by anything.
- **Fixed (owner: wording, sources and dates, the two bugs):** the list of what the full report adds is rewritten to what the reports contain (`PREMIUM_POINTS`); a research section with nothing to report writes `NO_FINDINGS` and is dropped (`cleanModelSections`); links to search-results pages are removed (`removeSearchPageLinks`); the research call is told today's date and not to present past dates as upcoming, to link only pages that state the claim, and that the school's own site is not community sentiment; `PAID_TITLES` now has the names the prompts really use (and a test reads the prompt files so they cannot drift: `unit/section-headings-vs-prompts`).
- **Absence bug:** both reports said no absence data "because independent schools do not report", for state academies. Real cause: the move to the DfE's new statistics service lost school-level absence (its absence data sets are local authority, regional and national only, checked 2026-12-12), so every state school's A5 showed dashes. The wording is now true (`absenceUnavailableNote`) and the free table is a note, not dashes. Restoring the figures needs a school-level source: delivery card.
- **Correction to my own review:** I proposed building Ofsted Parent View; it already is fetched live and shown free. Card corrected.
- **Tests:** unit (search-link removal, NO_FINDINGS, absence wording for state and independent, heading classification against the prompt files), acceptance (nothing-found sections left out, search page not shown, today's date and the rules in the research call). Four golden files regenerated (only the absence line changed).
- **Follow-up cards:** Oxbridge data, school-level absence, outside voices (Mumsnet, Good Schools Guide), Parent View in the paid reading.

## 2026-12-12 — Live check of the honest reports, and one leak fixed
- **Live check (Reigate School, tagged internal, after the #161 deploy):** no search pages cited, the empty "what parents say" section left out, the admissions section says the next open event "has not been published yet" instead of inventing a date, and the absence section is truthful. One flaw: the visible absence note ended with an instruction meant for the model ("Do not draw any conclusion about this school's absence."). The reader's note now has only the fact; the instruction stays in the model's data block only (unit test added).

## 2027-01-01 — A plain "Wales isn't covered yet" answer on all four paths (owner: "yes please, Message for all the branches"; from visitor feedback "Wales is not covered? Or not working", 14 Dec)
- **Why:** every source the site reads is English (GIAS register, Ofsted, DfE results, financial data). A Welsh school or place came back as "School not found" (Branches 1, 2) or a thin area report (Branch 3), which looks like a fault. Welsh data is separate later work; this only says so honestly.
- **Built:** `functions/research/wales.js` and the feature `platform.wales_notice` (default on). Checked before the daily limit, so the answer costs nothing and uses no allowance; no lookup and no model call follows. Caught by: words in the question (Wales, Welsh, Cymru, Ysgol, the 22 councils and some unmistakable towns; "What matters to me" wishes ignored); a Welsh postcode typed (postcodes.io country, only asked for postcode areas that can be Welsh; a border outward code is not treated as Wales); a place name that resolves to a Welsh postcode (Branch 3); a school the register found at a Welsh postcode (Branches 1, 2).
- **Tests:** unit (`wales.test.js`) and acceptance (each branch answered in code with no model call; flag on and off).
- **Card:** https://trello.com/c/eDVj1utL (linked both ways with the feedback card).

## 2027-01-02 — Feedback tickets on the board: school attendance is back (owner's ticket: "Redriff primary has attendance on the find-compare-schools resource, but you keep saying it's not published")
- **Cause:** since the move to the DfE statistics API, school-level absence was missing for every state school (the API's absence data sets are local authority, regional and national only). The owner pointed at the source that has it: the DfE "Find and compare school and college profiles" service publishes attendance and persistent absence per school, server-rendered, with the local authority and England averages for schools of the same type.
- **Built:** `functions/research/attendance.js` (address, parser, rows in the old shape), fetched with the other school data for state schools and stored as `ABS_<year>` only when the data has no absence of its own. The Absence section now shows school, local authority and England for the year, with the source link and the pupil counts (Redriff 2024/25: attendance 95.3%, so overall absence 4.7% against 5.3% in Southwark and 5.2% in England; persistent absence 10.2%, 39 of 382 pupils, against 14.5% and 13.0%); the model's data block carries the same; the source is listed under the official data. The averages are for the same type of school, a better comparison than the old single England figure. A school with no figure (too new or small, or the service down) says so truthfully (no claim about independent schools); independent schools are not asked.
- **Also today:** the Wales ticket (feedback 14 Dec) was already fixed by another session (#163) and checked live; closed.
- **Tests:** unit (parser on the saved real page and on rubbish, the rows, the Absence section with and without the figures, the official-sources link), a live contract test of the page, the test stubs answer the new host (the real Redriff page; "not found" for every other school), one golden file regenerated (the wording of the note only). Offline 1,837 tests.
