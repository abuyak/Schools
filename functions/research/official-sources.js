/**
 * "Official Sources": the government data behind the tables of an answer, listed by the SERVER from what was actually found for each
 * school (feedback ticket kscq1Sy0, owner 2026-12-07: "gov uk, gias, dfe are not specified neither in primary, nor in secondary sources").
 * The model's own "Primary Sources" (what it cites) and "Secondary Sources" (web pages it read) stay as they are, below this list.
 * Nothing here is written by the model, and a source is listed only when its data really reached the answer.
 */

const GIAS = (urn) => `https://www.get-information-schools.service.gov.uk/Establishments/Establishment/Details/${urn}`;
const COMPARE = (urn) => `https://www.compare-school-performance.service.gov.uk/school/${urn}`;
const FINANCE = (urn) => `https://financial-benchmarking-and-insights-tool.education.gov.uk/school/${urn}`;
const OFSTED = (urn) => `https://reports.ofsted.gov.uk/provider/21/${urn}`;
const PARENT_VIEW = 'https://parentview.ofsted.gov.uk/';
const ISI = 'https://www.isi.net/';
const CENSUS = 'https://www.nomisweb.co.uk/';
const ATTENDANCE = (urn) => `https://find-compare-schools-colleges.service.gov.uk/school/${urn}/school/attendance`;
const IMD = 'https://www.gov.uk/government/collections/english-indices-of-deprivation';
const LAND_REGISTRY = 'https://www.gov.uk/government/collections/price-paid-data';

const isExamNamespace = (k) => /^KS[245]_\d+$/.test(k);

/** The links for ONE school, only for data that is really present on it. @returns {{label:string, url:string}[]} */
export function officialLinks(s) {
  const urn = s?.identity?.urn;
  if (!urn) return [];
  const out = [{ label: 'Get Information About Schools (the school record)', url: GIAS(urn) }];
  if (s.performance && Object.keys(s.performance).some(isExamNamespace)) out.push({ label: 'DfE Compare school performance (exam results)', url: COMPARE(urn) });
  if (s.ofsted) out.push(s.identity?.isIndependent ? { label: 'Independent Schools Inspectorate (inspection)', url: ISI } : { label: 'Ofsted inspection reports', url: OFSTED(urn) });
  if (s.ofsted?.parentView) out.push({ label: 'Ofsted Parent View', url: PARENT_VIEW });
  if (s.performance && Object.values(s.performance).flat().some(r => r.variable === 'ATT_YEAR')) out.push({ label: 'DfE Find and compare (school attendance)', url: ATTENDANCE(urn) });
  if (s.financial) out.push({ label: 'DfE Financial Benchmarking and Insights Tool', url: FINANCE(urn) });
  if (s.area) {
    out.push({ label: 'Census 2021 (ONS, via Nomis)', url: CENSUS });
    out.push({ label: 'English Indices of Deprivation (DLUHC)', url: IMD });
    out.push({ label: 'HM Land Registry price paid data', url: LAND_REGISTRY });
  }
  return out;
}

const link = (l) => `[${l.label}](${l.url})`;

/**
 * The body of the "Official Sources" section: one bullet per school (its name, then its links), or null when there is nothing to list.
 * @param {object[]} schools  the schools govuk.js found (identity, ofsted, performance, financial, area ...)
 */
export function officialSourcesBody(schools) {
  const list = (schools ?? []).filter(s => s?.identity?.urn);
  if (!list.length) return null;
  const lines = list.map(s => {
    const links = officialLinks(s);
    const name = s.identity.officialName ?? s.input ?? `URN ${s.identity.urn}`;
    return list.length > 1 ? `- **${name}**: ${links.map(link).join(' · ')}` : `- ${links.map(link).join('\n- ')}`;
  });
  return `Government data used in the tables of this answer (listed by School Scanner from what was found, not written by the AI):\n${lines.join('\n')}`;
}

/**
 * Adds the "Official Sources" section just before the model's sources (or at the end), once. Sections without data to list are returned unchanged.
 * @param {object[]} sections  the answer's sections
 * @param {object[]} schools   the schools found
 */
export function withOfficialSources(sections, schools) {
  const body = officialSourcesBody(schools);
  if (!body || !Array.isArray(sections) || sections.some(s => /^Official Sources$/i.test(s?.heading ?? ''))) return sections;
  const section = { heading: 'Official Sources', body, flag: 'none' };
  const at = sections.findIndex(s => /^(C\d+\.\s*)?(Primary )?Sources?$/i.test(s?.heading ?? ''));
  if (at >= 0) return [...sections.slice(0, at), section, ...sections.slice(at)];
  const secondary = sections.findIndex(s => /^Secondary Sources$/i.test(s?.heading ?? ''));
  if (secondary >= 0) return [...sections.slice(0, secondary), section, ...sections.slice(secondary)];
  return [...sections, section];
}
