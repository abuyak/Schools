/*
 * What the page assumes is switched on when it cannot ask the server (GET /api/features fails or is slow).
 * MUST match the defaults in functions/research/features.js: a test (unit/feature-coverage.test.js) fails if the two differ.
 * When the server answers, its answer replaces these.
 */
window.SS_FEATURE_DEFAULTS = {
  "branch.1": true,
  "branch.2": true,
  "branch.3": true,
  "branch.4": false,
  "platform.analytics": true,
  "platform.feedback_form": true,
  "platform.feedback_tickets": false,
  "platform.section_feedback": true,
  "platform.verdict_block": true,
  "platform.log_ip": true,
  "platform.rate_limit": true,
  "platform.wales_notice": true,
  "platform.paywall": false,
  "platform.paywall_test_unlock": false,
  "platform.paywall_fake_door": false,
  "platform.paywall_free_area_figures": false,
  "platform.paywall_preview": false
};
