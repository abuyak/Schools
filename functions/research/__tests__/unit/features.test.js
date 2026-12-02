/**
 * The feature registry and how it is resolved (features.js). Pure functions: no network, no handler.
 */
import { FEATURES, BRANCH_FEATURES, featureForEvent, parseFeatureSetting, resolveFeatures, isOn, applyPromptFeatures } from '../../features.js';

describe('parseFeatureSetting: only what it can read, never a guess', () => {
  test('id:off, id:on and the = spelling; comma, semicolon or newline between', () => {
    expect(parseFeatureSetting('branch.4:off,platform.paywall:on').overrides).toEqual({ 'branch.4': false, 'platform.paywall': true });
    expect(parseFeatureSetting('branch.4=off; branch.2 = off\nplatform.analytics:false').overrides).toEqual({ 'branch.4': false, 'branch.2': false, 'platform.analytics': false });
  });
  test('on/off words are forgiving: true false 1 0 yes no enabled disabled, any case', () => {
    expect(parseFeatureSetting('branch.1:OFF,branch.2:False,branch.3:0,branch.4:No').overrides).toEqual({ 'branch.1': false, 'branch.2': false, 'branch.3': false, 'branch.4': false });
    expect(parseFeatureSetting('platform.paywall:Yes').overrides).toEqual({ 'platform.paywall': true });
  });
  test('a typo is IGNORED and reported: it must not switch anything on or off', () => {
    const r = parseFeatureSetting('branch.9:off,branch.3:of,platform.paywall,:on,branch.2:off');
    expect(r.overrides).toEqual({ 'branch.2': false });
    expect(r.warnings).toHaveLength(4);
    expect(r.warnings.join('|')).toMatch(/unknown feature "branch\.9"/);
    expect(r.warnings.join('|')).toMatch(/"branch\.3": "of" is not on or off/);
    expect(r.warnings.join('|')).toMatch(/cannot read "platform\.paywall"/);
  });
  test('"defaults" and "none" mean nothing set (CI sends "defaults" for an empty variable, because SAM rejects an empty parameter)', () => {
    for (const v of ['defaults', 'DEFAULT', 'none', ' defaults ']) expect(parseFeatureSetting(v)).toEqual({ overrides: {}, warnings: [] });
    expect(parseFeatureSetting('defaults,branch.4:off').overrides).toEqual({ 'branch.4': false });
  });
  test('empty, undefined and whitespace give nothing and no warnings', () => {
    for (const v of ['', undefined, null, '  ,, ;']) expect(parseFeatureSetting(v)).toEqual({ overrides: {}, warnings: [] });
  });
});

describe('resolveFeatures', () => {
  test('with nothing set, every feature has its default', () => {
    const { flags, source } = resolveFeatures({ setting: '' });
    for (const [id, f] of Object.entries(FEATURES)) { expect(flags[id]).toBe(f.default); expect(source[id]).toBe('default'); }
    expect(isOn(flags, 'branch.3')).toBe(true);
    expect(isOn(flags, 'platform.paywall')).toBe(false);
  });
  test('the FEATURES setting overrides a default, and says where the answer came from', () => {
    const { flags, source } = resolveFeatures({ setting: 'branch.3:off,platform.paywall:on' });
    expect(flags['branch.3']).toBe(false); expect(source['branch.3']).toBe('env');
    expect(flags['platform.paywall']).toBe(true);
    expect(flags['branch.1']).toBe(true); expect(source['branch.1']).toBe('default');
  });
  test('a per-request setting beats the environment', () => {
    const { flags, source } = resolveFeatures({ setting: 'branch.3:off', requestSetting: 'branch.3:on' });
    expect(flags['branch.3']).toBe(true); expect(source['branch.3']).toBe('request');
  });
  test('warnings say which setting they came from', () => {
    const { warnings } = resolveFeatures({ setting: 'nope:off', requestSetting: 'branch.1:maybe' });
    expect(warnings).toEqual(['FEATURES: unknown feature "nope"', '_features: "branch.1": "maybe" is not on or off']);
  });
  test('an id that is not in the registry is OFF (a typo in code must not ship an unswitchable feature)', () => {
    expect(isOn(resolveFeatures({ setting: '' }).flags, 'branch.99')).toBe(false);
    expect(isOn(undefined, 'branch.1')).toBe(false);
  });
});

describe('the parent rule: a feature is on only if it and every ancestor are on', () => {
  const registry = {
    'branch.3': { label: 'b3', parent: null, default: true, kind: 'branch' },
    'section.b2': { label: 'b2', parent: 'branch.3', default: true, kind: 'section' },
    'crime.nearby': { label: 'nearby', parent: 'section.b2', default: true, kind: 'lookup' },
    'section.b4': { label: 'b4', parent: 'branch.3', default: true, kind: 'section' },
    'branch.1': { label: 'b1', parent: null, default: true, kind: 'branch' },
  };
  const on = (setting) => resolveFeatures({ setting, registry }).flags;
  test('turning a branch off turns off everything under it, to any depth, and nothing else', () => {
    expect(on('branch.3:off')).toEqual({ 'branch.3': false, 'section.b2': false, 'crime.nearby': false, 'section.b4': false, 'branch.1': true });
  });
  test('turning a section off turns off its lookups but not its siblings', () => {
    expect(on('section.b2:off')).toEqual({ 'branch.3': true, 'section.b2': false, 'crime.nearby': false, 'section.b4': true, 'branch.1': true });
  });
  test('turning a lookup off changes only that lookup', () => {
    expect(on('crime.nearby:off')).toEqual({ 'branch.3': true, 'section.b2': true, 'crime.nearby': false, 'section.b4': true, 'branch.1': true });
  });
  test('a child switched ON under a parent that is OFF stays off (the parent wins)', () => {
    const { flags, own } = resolveFeatures({ setting: 'branch.3:off,crime.nearby:on', registry });
    expect(own['crime.nearby']).toBe(true);
    expect(flags['crime.nearby']).toBe(false);
  });
});

describe('the registry helpers', () => {
  test('every branch id maps to a branch feature', () => {
    expect(BRANCH_FEATURES).toEqual({ prompt_branch_1: 'branch.1', prompt_branch_2: 'branch.2', prompt_branch_3: 'branch.3', prompt_branch_4: 'branch.4' });
    for (const id of Object.values(BRANCH_FEATURES)) expect(FEATURES[id].kind).toBe('branch');
  });
  test('analytics events are routed to their own feature; unknown events count as plain analytics', () => {
    expect(featureForEvent('feedback_submit')).toBe('platform.feedback_form');
    expect(featureForEvent('section_feedback')).toBe('platform.section_feedback');
    for (const e of ['branch_selected', 'question_submitted', 'result_rendered', 'anything', undefined]) expect(featureForEvent(e)).toBe('platform.analytics');
  });
});


describe('applyPromptFeatures: prompt text that belongs to a feature', () => {
  const T = 'before\n<!-- if:branch.3.web_admissions -->\nSEARCH THE WEB.\n<!-- /if:branch.3.web_admissions -->\n<!-- if:!branch.3.web_admissions -->\nDO NOT SEARCH.\n<!-- /if:!branch.3.web_admissions -->\nafter';
  const on = resolveFeatures({ setting: 'branch.3.web_admissions:on' }).flags;
  const off = resolveFeatures({ setting: '' }).flags;
  test('ON keeps the "if" block and drops the "if not" block; OFF the reverse; the markers never survive', () => {
    expect(applyPromptFeatures(T, on)).toBe('before\nSEARCH THE WEB.\nafter');
    expect(applyPromptFeatures(T, off)).toBe('before\nDO NOT SEARCH.\nafter');
  });
  test('a child feature is off when its parent is off, so its prompt text goes too', () => {
    const flags = resolveFeatures({ setting: 'branch.3:off,branch.3.web_admissions:on' }).flags;
    expect(applyPromptFeatures(T, flags)).toBe('before\nDO NOT SEARCH.\nafter');
  });
  test('an id that is not in the registry counts as OFF (and its "if not" text is kept)', () => {
    expect(applyPromptFeatures('a\n<!-- if:nope.x -->\nX\n<!-- /if:nope.x -->\nb', off)).toBe('a\nb');
    expect(applyPromptFeatures('a\n<!-- if:!nope.x -->\nX\n<!-- /if:!nope.x -->\nb', off)).toBe('a\nX\nb');
  });
  test('text with no markers, empty text and undefined pass through unchanged', () => {
    expect(applyPromptFeatures('plain text\n\nwith a paragraph', off)).toBe('plain text\n\nwith a paragraph');
    expect(applyPromptFeatures('', off)).toBe('');
    expect(applyPromptFeatures(undefined, off)).toBe('');
  });
  test('removing a block leaves no run of blank lines', () => {
    expect(applyPromptFeatures('a\n\n<!-- if:branch.3.web_admissions -->\nX\n<!-- /if:branch.3.web_admissions -->\n\nb', off)).toBe('a\n\nb');
  });
});
