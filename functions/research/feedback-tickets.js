/**
 * feedback-tickets.js — a card on a Trello board for each piece of written feedback (feature platform.feedback_tickets).
 *
 * The feedback form posts to the Lambda, which already writes a log line. With the feature on AND Trello configured, it also creates a
 * card in the "New" list. The page never talks to Trello (the key and token stay on the server). If anything is missing or Trello
 * fails, the log line is still written and the visitor sees no difference: a ticket is a convenience, never a reason to lose feedback.
 *
 * Settings (environment variables, set by the deploy from GitHub Actions secrets): TRELLO_KEY, TRELLO_TOKEN (needs read+write scope),
 * TRELLO_LIST_ID (the list new cards go to). None of them is ever logged.
 * APP_VERSION (the deploy sets it to the short commit id it ships) goes on each card and in the feedback log line, so a defect can be
 * read against the build the visitor was on. It is not secret.
 */

export const MIN_TEXT = 5;
const TITLE_CHARS = 60;
const TIMEOUT_MS = 6000;

/** @returns {{key:string, token:string, listId:string}|null} null unless all three are set */
export function trelloConfig(env = process.env) {
  const key = String(env.TRELLO_KEY ?? '').trim(), token = String(env.TRELLO_TOKEN ?? '').trim(), listId = String(env.TRELLO_LIST_ID ?? '').trim();
  return key && token && listId ? { key, token, listId } : null;
}

/** The short commit id the deploy recorded, or '' (not set, or not a plain commit id: never put unchecked text on a card). */
export function appVersion(env = process.env) {
  const v = String(env.APP_VERSION ?? '').trim().toLowerCase();
  return /^[0-9a-f]{7,40}$/.test(v) ? v : '';
}
const COMMIT_URL = 'https://github.com/abuyak/Schools/commit/';

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
// Trello turns "@name" into a mention that can notify a person: put a zero-width space after the @ in text we do not control
const noMentions = (s) => String(s ?? '').replace(/@/g, '@​');
const looksLikeEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

/**
 * The card for one piece of feedback, or null if it should not make one (not the main form, or too short to be useful).
 * The email, if given, goes in the description in a code span (so it is not read as a mention), never in the title.
 * @param {{name?:string, branch?:string, section?:string, rating?:string, text?:string, email?:string}} f  the fields the page sent (already length-capped)
 * @param {Date} [now]
 * @param {string} [version]  appVersion(): the build that took the feedback
 */
export function ticketFor(f, now = new Date(), version = '') {
  if (f?.name !== 'feedback_submit') return null;                    // the thumbs on a section are counted in the logs, not ticketed
  const text = String(f.text ?? '').trim();
  if (oneLine(text).length < MIN_TEXT) return null;
  const m = /^prompt_branch_(\d)$/.exec(String(f.branch ?? ''));
  const tag = m ? `Branch ${m[1]}` : 'General';
  const title = oneLine(noMentions(text));
  const name = `[${tag}] ${title.length > TITLE_CHARS ? `${title.slice(0, TITLE_CHARS - 1).trimEnd()}…` : title}`;
  const email = oneLine(f.email);
  const lines = [
    '**Feedback from the School Scanner page**',
    '',
    ...noMentions(text).split(/\r?\n/).map(l => `> ${l}`),
    '',
    `- Branch: ${m ? `prompt_branch_${m[1]}` : 'not given'}`,
    `- Section: ${oneLine(noMentions(f.section)) || 'not given'}`,
    `- Rating: ${oneLine(f.rating) || 'not given'}`,
    `- Received: ${now.toISOString()}`,
    `- App version: ${version ? `${version} (${COMMIT_URL}${version})` : 'not recorded'}`,
    ...(email && looksLikeEmail(email) ? [`- Email (optional, given by the visitor): \`${email}\``] : []),
  ];
  return { name, desc: lines.join('\n'), label: m ? tag : null };      // label = the board's "Branch N" label, if the board has one
}

const TRELLO = 'https://api.trello.com/1';
const authHeader = (c) => `OAuth oauth_consumer_key="${c.key}", oauth_token="${c.token}"`;

// label name -> id for the board the list belongs to, looked up once per Lambda container (two small GETs); null = could not be read,
// and the card is then made without a label. Labels are a convenience: they never block a card.
let labelCache = null;
export function resetLabelCache() { labelCache = null; }
async function labelIds(config, fetchFn) {
  if (labelCache) return labelCache;
  const get = async (path) => {
    const res = await fetchFn(`${TRELLO}${path}`, { headers: { Authorization: authHeader(config) }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error('refused');
    return res.json();
  };
  const list = await get(`/lists/${encodeURIComponent(config.listId)}?fields=idBoard`);
  if (!list?.idBoard) throw new Error('no board');
  const labels = await get(`/boards/${encodeURIComponent(list.idBoard)}/labels?fields=name&limit=100`);
  labelCache = Object.fromEntries((Array.isArray(labels) ? labels : []).filter(l => l?.name && l?.id).map(l => [l.name, l.id]));
  return labelCache;
}

/**
 * Creates the card. Never throws; returns {ok, status?, reason?, labelled?}. Credentials go in the Authorization header (not the address,
 * which proxies and logs keep), and nothing about them is returned or logged. The "Branch N" label is added when the board has one.
 */
export async function createFeedbackCard(ticket, { config, fetchFn = globalThis.fetch } = {}) {
  if (!config || !ticket) return { ok: false, reason: 'not_configured' };
  let idLabels = [];
  if (ticket.label) {
    try { const id = (await labelIds(config, fetchFn))[ticket.label]; if (id) idLabels = [id]; } catch { /* no label: the card is still made */ }
  }
  try {
    const res = await fetchFn(`${TRELLO}/cards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authHeader(config) },
      body: JSON.stringify({ idList: config.listId, name: ticket.name, desc: ticket.desc, pos: 'top', ...(idLabels.length ? { idLabels } : {}) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return res.ok ? { ok: true, status: res.status, labelled: idLabels.length > 0 } : { ok: false, status: res.status, reason: 'trello_refused' };
  } catch (err) {
    return { ok: false, reason: err?.name === 'TimeoutError' ? 'timeout' : 'network' };
  }
}
