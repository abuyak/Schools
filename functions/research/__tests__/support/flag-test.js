/**
 * flagTest(id, 'on'|'off', title, fn, timeout): an ordinary test whose title starts "[flag <id> <state>]".
 * __tests__/unit/feature-coverage.test.js looks for these (call sites with a literal id, or literal "[flag id state]" titles) and
 * fails if any feature in features.js lacks an "on" test or an "off" test.
 */
export const flagTest = (id, state, title, fn, timeout) => test(`[flag ${id} ${state}] ${title}`, fn, timeout);
