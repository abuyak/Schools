/**
 * features.js — the one place that says what can be switched on and off.
 *
 * Everything the product does is a FEATURE with an id, a parent and a default:
 *   branch.N     the four question paths (a branch is a feature)
 *   platform.*   analytics, the feedback form, per-section thumbs, the paywall
 * (Phase 2 adds the sections and lookups inside each branch, with the branch as their parent.)
 *
 * RULE: a feature is ON only if it AND every ancestor are on. Turn off branch.3 and everything under it goes with it.
 *
 * HOW TO CHANGE ONE (no code change):  the format is  id:on|off, comma separated  ("=" works as well as ":"), e.g.
 *     FEATURES=branch.4:off,platform.paywall:on
 *   LASTING: set the GitHub repository variable FEATURES (Settings > Secrets and variables > Actions > Variables), then
 *            Actions > "Test and Deploy" > Run workflow on master. Every later deploy keeps it. Empty = every feature at its default.
 *   AT ONCE: edit the Lambda's FEATURES environment variable in the AWS console. The NEXT deploy puts the repository variable back.
 * TO TRY ONE ON A SINGLE REQUEST: send `_features` (same format) together with `_adminKey`.
 *
 * Resolution order, later wins:  defaults below  <  FEATURES  <  _features (admin only).
 *
 * ADDING A FEATURE: add it here, use isOn(flags, id) where it acts (and skip the work, not just the output, when it is off),
 * and add `[flag <id> on]` and `[flag <id> off]` tests: __tests__/unit/feature-coverage.test.js fails if either is missing.
 * The front end keeps a copy of the defaults in web/feature-defaults.js; a test fails if the two differ.
 */

/** @typedef {{label:string, parent:string|null, default:boolean, kind:'branch'|'platform'|'section'|'lookup', note?:string}} Feature */

/** @type {Record<string, Feature>} */
export const FEATURES = {
  'branch.1': { label: 'Branch 1: evaluate a school', parent: null, default: true, kind: 'branch' },
  'branch.2': { label: 'Branch 2: compare schools', parent: null, default: true, kind: 'branch' },
  'branch.1.name_autocorrect': { label: 'Branch 1: a school name that matches nothing but is plainly a misspelling of one school (e.g. "primaery") is corrected, and the answer says so', parent: 'branch.1', default: true, kind: 'lookup', note: 'off: a name that matches nothing gets "School not found" with a "did you mean" list, as before' },
  'branch.1.sentiment_areas': { label: 'Branch 1: Community Sentiment as labelled areas (Parent View, Mumsnet and forums, guides and rating sites) with dated quotes, then one overall reading; a source that cannot be read is said to be unreadable', parent: 'branch.1', default: true, kind: 'section', note: 'off: the old single Community Sentiment section (Mumsnet / Reddit search). On: three searches (Mumsnet, guides and rating sites, Reddit) and the structured prompt. On by default since 2027-01-02 (owner: free for all); switch off with FEATURES=branch.1.sentiment_areas:off.' },
  'branch.1.oxbridge': { label: 'Branch 1: Oxford and Cambridge admissions for this school (applications, offers, places taken up, from the two universities\' published per-school figures) as a sixth-form area of Academic Performance', parent: 'branch.1', default: true, kind: 'section', note: 'off: no Oxbridge area and nothing about it in the model\'s data. On: matched by postcode and name from a bundled yearly snapshot (sources/oxbridge-by-school.json); no match, no area. On by default since 2027-01-02 (owner: free for all); switch off with FEATURES=branch.1.oxbridge:off.' },
  'branch.2.name_autocorrect': { label: 'Branch 2: a school name that matches nothing but is plainly a misspelling of one school is corrected, and the answer says so', parent: 'branch.2', default: true, kind: 'lookup', note: 'off: that school\'s column stays empty, as before' },
  'branch.3': { label: 'Branch 3: check an area', parent: null, default: true, kind: 'branch' },
  'branch.4': { label: 'Branch 4: plan backup options', parent: null, default: false, kind: 'branch', note: 'off by default: not enough official data behind it yet (it is one web-research call); turn on with FEATURES=branch.4:on' },

  'branch.3.web_admissions': { label: 'Branch 3: web research into the admissions rules of each shortlisted school', parent: 'branch.3', default: false, kind: 'lookup', note: 'off: no web-search tool in the request and no instruction to search, so no search tokens; Access comes from the register only' },

  'branch.3.place_lookup': { label: 'Branch 3: find the place when an area NAME (not a postcode) is given', parent: 'branch.3', default: true, kind: 'lookup', note: 'off: no place-name lookup (postcodes.io places, OpenStreetMap); a question with no postcode gets a plain request for one, with no model call' },
  'branch.3.further_out': { label: 'Branch 3: when a phase (primary or secondary) has no state school within a mile, look for the nearest ones up to 3 miles away', parent: 'branch.3', default: true, kind: 'lookup', note: 'off: no wider search; a missing phase is simply Not rated' },
  'branch.3.tailoring': { label: 'Branch 3: answer what the parent wrote under "What matters to you?" from real figures (a small model plans which facts to look up from a closed catalogue, code adds the table columns and a ranked list, the main model writes from them)', parent: 'branch.3', default: true, kind: 'section', note: 'off: no planner call, no extra columns, no A3 "Your Priority" section; the answer is as it was before' },
  'branch.3.shortlist': { label: 'Branch 3: A3 "Where to look first", a shortlist chosen by rule from the A2 table (open to any child; entry criteria; independent), no model', parent: 'branch.3', default: true, kind: 'section', note: 'off: the model writes the old A3 Quick Comparison Grid again (the prompt asks for it, and a shortlist from the code is not built or shown)' },
  'branch.3.area_assessment': { label: 'Branch 3: B5, a critical AI reading of the area figures in B1 to B4 (safety, prices, who lives there, getting around)', parent: 'branch.3', default: true, kind: 'section', note: 'off: B1-B4 facts are not handed to the model, the prompt has no B5 instruction, and a B5 the model returns anyway is dropped' },

  'platform.analytics': { label: 'Usage analytics (branch chosen, question sent, result shown)', parent: null, default: true, kind: 'platform' },
  'platform.feedback_form': { label: 'The feedback form at the bottom of an answer', parent: null, default: true, kind: 'platform' },
  'platform.feedback_tickets': { label: 'A Trello card for each piece of written feedback (needs the feedback form and the TRELLO_* settings)', parent: 'platform.feedback_form', default: false, kind: 'platform', note: 'off by default until the Trello secrets are set; off: no call to Trello, the feedback is only logged' },
  'platform.section_feedback': { label: 'Thumbs up and down on each section', parent: null, default: true, kind: 'platform' },
  'platform.verdict_block': { label: 'The verdict block at the top of an answer (headline, reason, colour bar)', parent: null, default: true, kind: 'platform', note: 'off: the model is not asked for a verdict (schema and prompt), no verdict is sent and the page shows the plain header' },
  'platform.log_ip': { label: "The visitor's internet (IP) address in the log lines for questions and feedback (personal data: the privacy notice at /privacy.html says so)", parent: null, default: true, kind: 'platform', note: 'ON since 2026-12-08, released together with the published privacy notice (owner decision: "enable ip logging and publish privacy policy"). Off (FEATURES=platform.log_ip:off): the address is not read for logging at all.' },
  'platform.rate_limit': { label: 'A daily limit on answers: per visitor and for the whole site (needs the RATE_LIMIT_TABLE setting)', parent: null, default: true, kind: 'platform', note: 'off: no counting and no limit; with no table configured it does nothing either way' },
  'platform.wales_notice': { label: "A plain \"Wales isn't covered yet\" answer when the question is about a school or place in Wales (every source here is English)", parent: null, default: true, kind: 'platform', note: 'off: a question about Wales goes through as before (an English-data answer with little or nothing for a Welsh school)' },
  'platform.paywall': { label: 'The paywall: a free answer (government lookups, the small summary call and the tables built by code) and the full research only on unlock', parent: null, default: false, kind: 'platform', note: 'off: every answer is the full one, as before. On: Branches 1 and 2 return the free answer only; the big research call (web search) does not run until an unlock. Admin-keyed requests are never limited. Branch 4 is not paywalled.' },
  'platform.paywall_test_unlock': { label: 'A free unlock button under the free answer (for the test site only: it stands in for buying the full report)', parent: 'platform.paywall', default: false, kind: 'platform', note: 'off: the free answer says the full report is not on sale yet and offers no unlock. Never switch this on for the real site: it gives the full report away.' },
  'platform.paywall_fake_door': { label: 'Under a free answer, the three prices (one report, 5 reports, 40 reports) as buttons that only COUNT which one is chosen: nothing is sold and nothing is charged, and the visitor is told so', parent: 'platform.paywall', default: false, kind: 'platform', note: 'off: no price buttons. The test of whether anyone would pay, and which offer they pick (docs/paywall-design.md step 2). Counted as the analytics event unlock_interest.' },
  'platform.paywall_free_area_figures': { label: 'Keep the area figures (Area Profile, Crime & Safety, Housing, Connectivity) in the FREE area answer (Branch 3) instead of holding them back for the full report', parent: 'platform.paywall', default: false, kind: 'platform', note: 'off (the default): with the paywall on they are held back and listed as "also in the full report" (owner\'s decision 2026-12-11: the free answer showed too much). on: they stay free. Branches 1 and 2 keep all their tables free until the owner decides (LOCKED_FREE_TITLES in paywall.js).' },
  'platform.paywall_preview': { label: 'Preview of the paywall: the sections that will sit behind it are tinted and labelled "Behind the paywall" (nothing is hidden or locked)', parent: null, default: false, kind: 'platform', note: 'for the test site: deploy it with features platform.paywall_preview:on. Which sections count as paid is decided on the server (section-titles.js, isPaidSection); the page only draws the tint' },
};

/** The research branches, in the order the page shows them. */
export const BRANCH_FEATURES = { prompt_branch_1: 'branch.1', prompt_branch_2: 'branch.2', prompt_branch_3: 'branch.3', prompt_branch_4: 'branch.4' };

/** Which feature each analytics/feedback event name belongs to (anything not listed is plain analytics). */
export const EVENT_FEATURES = { feedback_submit: 'platform.feedback_form', section_feedback: 'platform.section_feedback' };
export const featureForEvent = (name) => EVENT_FEATURES[String(name ?? '')] ?? 'platform.analytics';

const TRUE = new Set(['on', 'true', '1', 'yes', 'enabled']);
const FALSE = new Set(['off', 'false', '0', 'no', 'disabled']);

/**
 * Parses "id:off,other:on" (or "id=off"). Anything it cannot understand is IGNORED and reported, never guessed at:
 * a typo must not switch a feature off by accident, or on.
 * @returns {{overrides: Record<string,boolean>, warnings: string[]}}
 */
export function parseFeatureSetting(text, registry = FEATURES) {
  const overrides = {}; const warnings = [];
  for (const raw of String(text ?? '').split(/[,\n;]/)) {
    const token = raw.trim();
    if (!token || /^(defaults?|none)$/i.test(token)) continue;      // "defaults" is what CI sends for an empty variable (SAM rejects an empty parameter)
    const m = /^([a-z0-9_.]+)\s*[:=]\s*([a-z0-9]+)$/i.exec(token);
    if (!m) { warnings.push(`cannot read "${token.slice(0, 60)}" (expected id:on or id:off)`); continue; }
    const id = m[1].toLowerCase(), word = m[2].toLowerCase();
    if (!registry[id]) { warnings.push(`unknown feature "${id}"`); continue; }
    if (TRUE.has(word)) overrides[id] = true;
    else if (FALSE.has(word)) overrides[id] = false;
    else warnings.push(`"${id}": "${m[2]}" is not on or off`);
  }
  return { overrides, warnings };
}

/**
 * @param {{ setting?: string, requestSetting?: string|null, registry?: object }} [o]  setting = the FEATURES environment variable (registry: tests only);
 *        requestSetting = a per-request override the caller has ALREADY checked is allowed (admin key)
 * @returns {{ flags: Record<string,boolean>, own: Record<string,boolean>, source: Record<string,'default'|'env'|'request'>, warnings: string[] }}
 *   flags = the answer (own state AND every ancestor); own = each feature's own state before the parent rule
 */
export function resolveFeatures({ setting = process.env.FEATURES, requestSetting = null, registry = FEATURES } = {}) {
  const env = parseFeatureSetting(setting, registry), req = parseFeatureSetting(requestSetting, registry);
  const own = {}, source = {};
  for (const [id, f] of Object.entries(registry)) {
    own[id] = f.default; source[id] = 'default';
    if (id in env.overrides) { own[id] = env.overrides[id]; source[id] = 'env'; }
    if (id in req.overrides) { own[id] = req.overrides[id]; source[id] = 'request'; }
  }
  const flags = {};
  const effective = (id) => (id in flags ? flags[id] : (flags[id] = own[id] && (registry[id].parent ? effective(registry[id].parent) : true)));
  for (const id of Object.keys(registry)) effective(id);
  return { flags, own, source, warnings: [...env.warnings.map(w => `FEATURES: ${w}`), ...req.warnings.map(w => `_features: ${w}`)] };
}

/** Is this feature on? An id that is not in the registry is OFF (a typo in code must not ship a feature that cannot be turned off). */
export const isOn = (flags, id) => flags?.[id] === true;

/**
 * Prompt text that belongs to a feature. In a prompt file wrap it:
 *     <!-- if:branch.3.web_admissions --> ...text kept only when the feature is ON... <!-- /if:branch.3.web_admissions -->
 *     <!-- if:!branch.3.web_admissions --> ...text kept only when it is OFF... <!-- /if:!branch.3.web_admissions -->
 * Dropped blocks are removed completely, so a feature that is off costs no prompt tokens and cannot make the model do the work.
 * A block for an id that is not in the registry is treated as OFF. The marker comments themselves never reach the model.
 */
export function applyPromptFeatures(text, flags) {
  return String(text ?? '')
    .replace(/[ \t]*<!--\s*if:(!?)([a-z0-9_.]+)\s*-->[ \t]*\n?([\s\S]*?)<!--\s*\/if:\1\2\s*-->[ \t]*\n?/gi, (m, not, id, inner) => ((isOn(flags, id.toLowerCase()) !== (not === '!')) ? inner : ''))
    .replace(/\n{3,}/g, '\n\n');
}

/** What the front end is told: just the resolved on/off map. */
export const publicFeatures = (flags) => ({ ...flags });
