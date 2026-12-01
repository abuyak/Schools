/**
 * Grounding check: does every number in model-written prose appear in the data block the model was given?
 *
 * This is the cheap, deterministic half of the eval for model call 2 (and call 1): a figure in the prose that
 * is not in the data is either invented or taken from the open web without a source. It does not judge
 * wording; it flags numbers for a human or a judge model to look at. Used in tests (canned model output) and
 * by the on-demand eval runner on real output.
 */

const MONTHS = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i;

/** Numbers worth checking: money, percentages, decimals, and integers >= 10 that are not years or dates. */
export function extractNumbers(text) {
  const cleaned = String(text ?? '')
    .replace(/\b[ABC]\d+(?:\.\d+)?\b/g, ' ')          // section ids: A3.1, B2
    .replace(/https?:\/\/\S+/g, ' ');                 // urls
  const out = [];
  const re = /£?\s?\d[\d,]*(?:\.\d+)?\s?%?/g;
  let m;
  while ((m = re.exec(cleaned)) !== null) {
    const raw = m[0].trim();
    const value = parseFloat(raw.replace(/[£,%\s]/g, ''));
    if (Number.isNaN(value)) continue;
    const isMoney = raw.startsWith('£'), isPct = raw.endsWith('%'), isDecimal = /\.\d/.test(raw);
    if (!isMoney && !isPct && !isDecimal) {
      if (value < 10) continue;                                              // "5 years", "2 schools"
      if (Number.isInteger(value) && value >= 1900 && value <= 2100) continue; // years
      const after = cleaned.slice(m.index + m[0].length, m.index + m[0].length + 12).trim();
      const before = cleaned.slice(Math.max(0, m.index - 12), m.index).trim().split(/\s+/).pop() ?? '';
      if (MONTHS.test(after) || MONTHS.test(before)) continue;               // "27 January", "May 19"
    }
    out.push({ raw, value });
  }
  return out;
}

const close = (a, b) => Math.abs(a - b) <= Math.max(0.051, Math.abs(b) * 0.005);

/**
 * @param {string} prose   model-written text
 * @param {string} data    the data block the model was given
 * @param {{allowDerived?: boolean}} opts  allowDerived: accept a difference of two data numbers ("ahead by 1.7")
 * @returns {{raw:string,value:number}[]}  numbers in the prose that are not in the data
 */
export function findUngroundedNumbers(prose, data, { allowDerived = true } = {}) {
  const have = extractNumbers(data).map(n => n.value);
  const unique = [...new Set(have)];
  const derived = new Set();
  if (allowDerived && unique.length <= 600) {
    for (let i = 0; i < unique.length; i++) for (let j = i + 1; j < unique.length; j++) derived.add(Math.abs(unique[i] - unique[j]));
  }
  return extractNumbers(prose).filter(n =>
    !unique.some(d => close(n.value, d)) && !(allowDerived && [...derived].some(d => close(n.value, d))));
}
