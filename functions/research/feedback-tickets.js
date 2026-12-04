/**
 * feedback-tickets.js — a card on a Trello board for each piece of written feedback (feature platform.feedback_tickets).
 *
 * The feedback form posts to the Lambda, which already writes a log line. With the feature on AND Trello configured, it also creates a
 * card in the "New" list. The page never talks to Trello (the key and token stay on the server). If anything is missing or Trello
 * fails, the log line is still written and the visitor sees no difference: a ticket is a convenience, never a reason to lose feedback.
 *
 * Settings (environment variables, set by the deploy from GitHub Actions secrets): TRELLO_KEY, TRELLO_TOKEN (needs read+write scope),
 * TRELLO_LIST_ID (the list new cards go to). None of them is ever logged.
 */

export const MIN_TEXT = 5;
const TITLE_CHARS = 60;
const TRELLO_CARDS = 'https://api.trello.com/1/cards';
const TIMEOUT_MS = 6000;

/** @returns {{key:string, token:string, listId:string}|null} null unless all three are set */
export function trelloConfig(env = process.env) {
  const key = String(env.TRELLO_KEY ?? '').trim(), token = String(env.TRELLO_TOKEN ?? '').trim(), listId = String(env.TRELLO_LIST_ID ?? '').trim();
  return key && token && listId ? { key, token, listId } : null;
}

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
// Trello turns "@name" into a mention that can notify a person: put a zero-width space after the @ in text we do not control
const noMentions = (s) => String(s ?? '').replace(/@/g, '@​');
const looksLikeEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

/**
 * The card for one piece of feedback, or null if it should not make one (not the main form, or too short to be useful).
 * The email, if given, goes in the description in a code span (so it is not read as a mention), never in the title.
 * @param {{name?:string, branch?:string, section?:string, rating?:string, text?:string, email?:string}} f  the fields the page sent (already length-capped)
 * @param {Date} [now]
 */
export function ticketFor(f, now = new Date()) {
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
    ...(email && looksLikeEmail(email) ? [`- Email (optional, given by the visitor): \`${email}\``] : []),
  ];
  return { name, desc: lines.join('\n') };
}

/**
 * Creates the card. Never throws; returns {ok, status?, reason?}. Credentials go in the Authorization header (not the address, which
 * proxies and logs keep), and nothing about them is returned or logged.
 */
export async function createFeedbackCard(ticket, { config, fetchFn = globalThis.fetch } = {}) {
  if (!config || !ticket) return { ok: false, reason: 'not_configured' };
  try {
    const res = await fetchFn(TRELLO_CARDS, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `OAuth oauth_consumer_key="${config.key}", oauth_token="${config.token}"`,
      },
      body: JSON.stringify({ idList: config.listId, name: ticket.name, desc: ticket.desc, pos: 'top' }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return res.ok ? { ok: true, status: res.status } : { ok: false, status: res.status, reason: 'trello_refused' };
  } catch (err) {
    return { ok: false, reason: err?.name === 'TimeoutError' ? 'timeout' : 'network' };
  }
}
