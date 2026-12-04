/**
 * Feedback tickets (platform.feedback_tickets): the card built for a piece of written feedback, and the call to Trello.
 * The credentials go in the Authorization header, are never in the address, the body or any return value, and a failure never throws.
 */
import { trelloConfig, ticketFor, createFeedbackCard, resetLabelCache, appVersion, MIN_TEXT } from '../../feedback-tickets.js';

const NOW = new Date('2026-12-04T10:00:00Z');
const form = (o = {}) => ({ name: 'feedback_submit', branch: 'prompt_branch_3', section: 'B4. Connectivity', rating: 'up', text: 'The stations table was useful but I wanted bus routes too.', email: '', ...o });

describe('trelloConfig: all three settings or nothing', () => {
  test('needs key, token and list', () => {
    expect(trelloConfig({ TRELLO_KEY: 'k', TRELLO_TOKEN: 't', TRELLO_LIST_ID: 'l' })).toEqual({ key: 'k', token: 't', listId: 'l' });
    for (const missing of ['TRELLO_KEY', 'TRELLO_TOKEN', 'TRELLO_LIST_ID']) {
      const env = { TRELLO_KEY: 'k', TRELLO_TOKEN: 't', TRELLO_LIST_ID: 'l', [missing]: '' };
      expect(trelloConfig(env)).toBeNull();
    }
    expect(trelloConfig({})).toBeNull();
    expect(trelloConfig({ TRELLO_KEY: '  k ', TRELLO_TOKEN: ' t', TRELLO_LIST_ID: 'l\n' })).toEqual({ key: 'k', token: 't', listId: 'l' });
  });
});

describe('appVersion', () => {
  test('a plain short or full commit id passes (lower-cased); anything else is not recorded', () => {
    expect(appVersion({ APP_VERSION: '4aa9e82' })).toBe('4aa9e82');
    expect(appVersion({ APP_VERSION: ' 4AA9E82 ' })).toBe('4aa9e82');
    expect(appVersion({ APP_VERSION: '4aa9e82bd96d4dd5b5a72344c778f9e7964f4847' })).toHaveLength(40);
    for (const bad of ['', undefined, 'main', '4aa9e8', 'abc1234; ls', '4aa9e82 2026-12-04', '[x](http://evil)']) expect(appVersion({ APP_VERSION: bad })).toBe('');
  });
  test('the card names the build, or says it was not recorded', () => {
    expect(ticketFor(form(), NOW, '4aa9e82').desc).toContain('- App version: 4aa9e82 (https://github.com/abuyak/Schools/commit/4aa9e82)');
    expect(ticketFor(form(), NOW).desc).toContain('- App version: not recorded');
  });
});

describe('ticketFor', () => {
  test('a card with the branch in the title, the text quoted, and the facts listed', () => {
    const t = ticketFor(form(), NOW);
    expect(t.name).toBe('[Branch 3] The stations table was useful but I wanted bus routes too.');
    expect(t.desc).toContain('> The stations table was useful but I wanted bus routes too.');
    expect(t.desc).toContain('- Branch: prompt_branch_3');
    expect(t.desc).toContain('- Section: B4. Connectivity');
    expect(t.desc).toContain('- Rating: up');
    expect(t.desc).toContain('- Received: 2026-12-04T10:00:00.000Z');
    expect(t.desc).not.toMatch(/Email/);
    expect(t.label).toBe('Branch 3');
  });
  test('only the main form makes a card; thumbs on a section and too-short text do not', () => {
    expect(ticketFor(form({ name: 'section_feedback' }), NOW)).toBeNull();
    expect(ticketFor(form({ name: 'branch_selected' }), NOW)).toBeNull();
    expect(ticketFor(form({ text: 'ok' }), NOW)).toBeNull();
    expect(ticketFor(form({ text: ' '.repeat(40) }), NOW)).toBeNull();
    expect(ticketFor(form({ text: 'x'.repeat(MIN_TEXT) }), NOW)).not.toBeNull();
    expect(ticketFor(undefined, NOW)).toBeNull();
  });
  test('a long first line is cut for the title but kept whole in the description; a missing branch is General', () => {
    const long = 'word '.repeat(60).trim();
    const t = ticketFor(form({ text: long, branch: '' }), NOW);
    expect(t.name.startsWith('[General] ')).toBe(true);
    expect(t.name.length).toBeLessThanOrEqual('[General] '.length + 60);
    expect(t.name.endsWith('…')).toBe(true);
    expect(t.desc).toContain(`> ${long}`);
    expect(t.desc).toContain('- Branch: not given');
    expect(t.label).toBeNull();                                                     // no branch, no label
  });
  test('the email is only in the description, in a code span so Trello does not read it as a mention, and only if it looks like one', () => {
    const t = ticketFor(form({ email: 'parent@example.com' }), NOW);
    expect(t.desc).toContain('`parent@example.com`');
    expect(t.name).not.toContain('example.com');
    expect(ticketFor(form({ email: 'not an email' }), NOW).desc).not.toMatch(/Email/);
  });
  test('"@name" in the visitor\'s text cannot become a mention that notifies someone', () => {
    const t = ticketFor(form({ text: 'please tell @someone about this problem', section: '@other' }), NOW);
    expect(t.name).not.toMatch(/@s/);
    expect(t.desc).not.toMatch(/@someone/);
    expect(t.desc).not.toMatch(/@other/);
    expect(t.desc).toContain('@​someone');
  });
  test('line breaks in the text stay inside the quote', () => {
    const t = ticketFor(form({ text: 'line one is here\nline two is here\n\n# not a heading' }), NOW);
    expect(t.desc).toContain('> line one is here\n> line two is here\n> \n> # not a heading');
    expect(t.name).toBe('[Branch 3] line one is here line two is here # not a heading');
  });
});

describe('createFeedbackCard', () => {
  const config = { key: 'KEYVALUE', token: 'TOKENVALUE', listId: 'LISTID' };
  const ticket = { name: '[Branch 1] hello there', desc: 'body' };
  beforeEach(() => resetLabelCache());
  const fakeFetch = (res) => { const calls = []; const fn = async (url, init) => { calls.push({ url, init }); if (res instanceof Error) throw res; return res; }; fn.calls = calls; return fn; };

  test('posts one card to the list, credentials in the Authorization header only', async () => {
    const f = fakeFetch({ ok: true, status: 200 });
    const r = await createFeedbackCard(ticket, { config, fetchFn: f });
    expect(r).toEqual({ ok: true, status: 200, labelled: false });                   // this ticket asks for no label
    expect(f.calls).toHaveLength(1);
    const { url, init } = f.calls[0];
    expect(url).toBe('https://api.trello.com/1/cards');                           // no key or token in the address
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('OAuth oauth_consumer_key="KEYVALUE", oauth_token="TOKENVALUE"');
    expect(JSON.parse(init.body)).toEqual({ idList: 'LISTID', name: '[Branch 1] hello there', desc: 'body', pos: 'top' });
    expect(init.body).not.toMatch(/KEYVALUE|TOKENVALUE/);
  });
  test('Trello refusing, a network error and a timeout all return a reason and never throw; no secret in the result', async () => {
    const refused = await createFeedbackCard(ticket, { config, fetchFn: fakeFetch({ ok: false, status: 401 }) });
    expect(refused).toEqual({ ok: false, status: 401, reason: 'trello_refused' });
    expect(await createFeedbackCard(ticket, { config, fetchFn: fakeFetch(new Error('boom KEYVALUE')) })).toEqual({ ok: false, reason: 'network' });
    const timeout = Object.assign(new Error('t'), { name: 'TimeoutError' });
    expect(await createFeedbackCard(ticket, { config, fetchFn: fakeFetch(timeout) })).toEqual({ ok: false, reason: 'timeout' });
    for (const r of [refused]) expect(JSON.stringify(r)).not.toMatch(/KEYVALUE|TOKENVALUE/);
  });
  test('without configuration or a ticket nothing is called', async () => {
    const f = fakeFetch({ ok: true, status: 200 });
    expect(await createFeedbackCard(ticket, { config: null, fetchFn: f })).toEqual({ ok: false, reason: 'not_configured' });
    expect(await createFeedbackCard(null, { config, fetchFn: f })).toEqual({ ok: false, reason: 'not_configured' });
    expect(f.calls).toHaveLength(0);
  });
});

describe('createFeedbackCard: the "Branch N" label', () => {
  const config = { key: 'KEYVALUE', token: 'TOKENVALUE', listId: 'LISTID' };
  beforeEach(() => resetLabelCache());
  /** A fake Trello: answers the two label lookups and the card POST; records every call. */
  const trello = ({ labels = [{ id: 'L1', name: 'Branch 1' }, { id: 'L3', name: 'Branch 3' }, { id: 'LB', name: 'Bug' }], listOk = true, labelsOk = true, cardOk = true } = {}) => {
    const calls = [];
    const fn = async (url, init) => {
      calls.push({ url, init });
      if (/\/lists\/LISTID\?fields=idBoard/.test(url)) return { ok: listOk, status: listOk ? 200 : 401, json: async () => ({ idBoard: 'BOARD' }) };
      if (/\/boards\/BOARD\/labels/.test(url)) return { ok: labelsOk, status: labelsOk ? 200 : 500, json: async () => labels };
      if (/\/cards$/.test(url)) return { ok: cardOk, status: cardOk ? 200 : 401 };
      throw new Error(`unexpected ${url}`);
    };
    fn.calls = calls; return fn;
  };
  const ticket = (label) => ({ name: '[Branch 3] hello there', desc: 'body', label });

  test('adds the label that matches the branch, found by name on the list\'s own board', async () => {
    const f = trello();
    const r = await createFeedbackCard(ticket('Branch 3'), { config, fetchFn: f });
    expect(r).toEqual({ ok: true, status: 200, labelled: true });
    expect(f.calls.map(c => c.url)).toEqual([
      'https://api.trello.com/1/lists/LISTID?fields=idBoard',
      'https://api.trello.com/1/boards/BOARD/labels?fields=name&limit=100',
      'https://api.trello.com/1/cards',
    ]);
    expect(JSON.parse(f.calls[2].init.body).idLabels).toEqual(['L3']);
    for (const c of f.calls) { expect(c.url).not.toMatch(/KEYVALUE|TOKENVALUE/); expect(c.init.headers.Authorization).toContain('KEYVALUE'); }
  });
  test('the labels are looked up once per container, not once per feedback', async () => {
    const f = trello();
    await createFeedbackCard(ticket('Branch 3'), { config, fetchFn: f });
    await createFeedbackCard(ticket('Branch 1'), { config, fetchFn: f });
    expect(f.calls.filter(c => /idBoard|\/labels/.test(c.url))).toHaveLength(2);        // the two lookups, once
    expect(JSON.parse(f.calls.at(-1).init.body).idLabels).toEqual(['L1']);
  });
  test('no matching label on the board, an unreadable board, or no label asked for: the card is still made, without one', async () => {
    const noMatch = trello(); const a = await createFeedbackCard(ticket('Branch 2'), { config, fetchFn: noMatch });
    expect(a).toEqual({ ok: true, status: 200, labelled: false });
    expect('idLabels' in JSON.parse(noMatch.calls.at(-1).init.body)).toBe(false);
    resetLabelCache();
    const broken = trello({ listOk: false }); const b = await createFeedbackCard(ticket('Branch 3'), { config, fetchFn: broken });
    expect(b.ok).toBe(true); expect(b.labelled).toBe(false);
    resetLabelCache();
    const none = trello(); const c = await createFeedbackCard(ticket(null), { config, fetchFn: none });
    expect(c.ok).toBe(true);
    expect(none.calls).toHaveLength(1);                                                   // no lookups at all when there is no label to find
  });
  test('a failed lookup is not remembered as "no labels": it is tried again next time', async () => {
    const f = trello({ labelsOk: false });
    await createFeedbackCard(ticket('Branch 3'), { config, fetchFn: f });
    await createFeedbackCard(ticket('Branch 3'), { config, fetchFn: f });
    expect(f.calls.filter(c => /idBoard/.test(c.url))).toHaveLength(2);
  });
});

