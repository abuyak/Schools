/**
 * wales.js — the honest answer for a question about Wales (feature platform.wales_notice).
 *
 * Every government source the site reads (GIAS, Ofsted, DfE performance, financial benchmarking, the schools register we bundle) covers
 * ENGLAND. Wales has its own inspectorate (Estyn, no overall grades), its own results measures and its own data sites, so a Welsh school
 * cannot be scored or ranked here without inventing a comparison. Until Wales is added as its own piece of work, a question that is
 * about Wales gets a plain "not covered yet" answer and NO lookup and NO model call (a model asked about a school we hold no data on
 * writes from memory).
 *
 * Caught three ways, cheapest first: words in the question (no network); a Welsh postcode typed or found (postcodes.io says the country);
 * a school the register DID find whose postcode is Welsh (index.js, Branches 1 and 2).
 */

// Only these postcode areas can be (wholly or partly) Welsh, so postcodes.io is asked about nothing else.
const MAYBE_WELSH_AREA = /^(CF|NP|SA|LL|LD|SY|CH|HR|GL)\d/i;

const COUNCILS = ['Anglesey', 'Gwynedd', 'Conwy', 'Denbighshire', 'Flintshire', 'Wrexham', 'Powys', 'Ceredigion', 'Pembrokeshire', 'Carmarthenshire', 'Swansea',
  'Neath Port Talbot', 'Bridgend', 'Vale of Glamorgan', 'Rhondda Cynon Taf', 'Merthyr Tydfil', 'Caerphilly', 'Blaenau Gwent', 'Torfaen', 'Monmouthshire', 'Cardiff'];
// Towns that are in Wales and nowhere else worth confusing them with (Newport, Bangor, Barry and the like are left out on purpose: the postcode settles those)
const TOWNS = ['Aberystwyth', 'Llandudno', 'Pontypridd', 'Rhyl', 'Colwyn Bay', 'Caernarfon', 'Carmarthen', 'Haverfordwest', 'Llanelli', 'Port Talbot', 'Cwmbran',
  'Aberdare', 'Tenby', 'Brecon', 'Abergavenny', 'Barmouth', 'Porthmadog', 'Holyhead', 'Bala'];
const WELSH_PLACE = new RegExp(`\\b(?:${[...COUNCILS, ...TOWNS].join('|')})\\b`, 'i');

/** The part of the question that is about WHERE: the parent's "What matters to me" wishes are free text and are left out. */
const askedPart = (question) => String(question ?? '').replace(/\s*What matters to me:[\s\S]*$/i, '');

/** True when the words of the question say Wales (no network). */
export function walesInText(question) {
  // "New South Wales" and "Prince of Wales" are not the country: take them out first
  const q = askedPart(question).replace(/\b(?:new south|prince(?:ss)? of)\s+wales\b/gi, ' ');
  return /\b(?:wales|welsh|cymru|ysgol)\b/i.test(q) || WELSH_PLACE.test(q);
}

/** The postcode (or outward code) in the question, when it can be Welsh at all. */
export function maybeWelshPostcode(question) {
  const q = askedPart(question);
  const full = /\b([A-Z]{1,2}\d{1,2}[A-Z]?)\s*(\d[A-Z]{2})\b/i.exec(q);
  if (full && MAYBE_WELSH_AREA.test(full[1])) return `${full[1]} ${full[2]}`.toUpperCase();
  const out = /\b([A-Z]{1,2}\d{1,2}[A-Z]?)\b/i.exec(q);
  return out && MAYBE_WELSH_AREA.test(out[1]) ? out[1].toUpperCase() : null;
}

/**
 * Is this postcode (or outward code) in Wales? Only asked for a postcode area that can be Welsh. An outward code that straddles the border
 * (postcodes.io lists both countries) is NOT treated as Welsh, so an English question is never turned away on a guess.
 * @param {(url:string)=>Promise<object|null>} fetchJson
 */
export async function isWelshPostcode(postcode, fetchJson) {
  const pc = String(postcode ?? '').trim();
  if (!pc || !MAYBE_WELSH_AREA.test(pc)) return false;
  const outward = !/\s|\d[A-Z]{2}$/i.test(pc);
  const j = await fetchJson(outward
    ? `https://api.postcodes.io/outcodes/${encodeURIComponent(pc)}`
    : `https://api.postcodes.io/postcodes/${encodeURIComponent(pc.replace(/\s+/g, ''))}`);
  const c = j?.result?.country;
  return Array.isArray(c) ? c.length > 0 && c.every(x => x === 'Wales') : c === 'Wales';
}

/** The question alone: words first, then a postcode. Returns { via } when the question is about Wales, else null. */
export async function walesInQuestion(question, fetchJson) {
  if (walesInText(question)) return { via: 'text' };
  const pc = maybeWelshPostcode(question);
  if (pc && await isWelshPostcode(pc, fetchJson).catch(() => false)) return { via: 'postcode' };
  return null;
}

/** A school the register found, at a Welsh postcode. */
export async function anyWelshSchool(schools, fetchJson) {
  for (const s of schools ?? []) {
    const pc = s?.identity?.postcode;
    if (pc && await isWelshPostcode(pc, fetchJson).catch(() => false)) return true;
  }
  return false;
}

export const WALES_RESULT = {
  status: 'not_covered',
  reason: 'wales',
  title: "Wales isn't covered yet",
  summary: "School Scanner is built on English government data (Ofsted grades, DfE results, the register of English schools), so it cannot yet report on schools or areas in Wales. No answer has been written: Wales has its own inspectorate and its own results measures, and a guess would be worse than nothing. Welsh schools are not ranked against English ones here, because the measures are not the same.",
  scorecard: [],
  sections: [
    {
      heading: 'What to do instead',
      body: [
        '- For a school or area in **England**, ask again with an English school name or postcode.',
        '- For a school in **Wales**, the Welsh Government publishes its own figures: [My Local School](https://mylocalschool.gov.wales/) for results and attendance, and the [address list of schools](https://gov.wales/address-list-schools).',
        '- Inspection reports for Welsh schools are on the [Estyn website](https://estyn.gov.wales/inspection-reports). Estyn does not give a single overall grade like "Good".',
      ].join('\n'),
    },
  ],
};
