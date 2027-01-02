/**
 * ACCEPTANCE (feedback ticket 2027-01-02, "Funding not retrieved for a state funded school"): the DfE Financial Benchmarking and Insights Tool closes for
 * the holidays and answers HTTP 200 with a notice. The answer must say THAT (temporary closure, reopening date), not "only available for state-funded
 * schools" or "may not be published", and must not let the model draw a conclusion from the gap.
 */
import { runScenario } from '../support/run-scenario.js';
import { DEFAULT_STUBS } from '../support/http-replay.js';
import { financeOutageReason } from '../../govuk.js';

const SLOW = 120_000;
const NOTICE = '<html><head><title>There is a problem with the service - Financial Benchmarking and Insights Tool - GOV.UK</title></head><body><h1>Sorry, there is a problem with the service</h1><p>Sorry, the service is unavailable</p><p>This service is temporarily unavailable over the Christmas and New Year period. You will be able to use the service again from 10.00am on Tuesday 5th January 2027.</p></body></html>';
const stubs = [...DEFAULT_STUBS, { host: 'financial-benchmarking-and-insights-tool.education.gov.uk', status: 200, type: 'text/html', body: NOTICE }];
const a6 = (r) => (r.body.sections ?? []).find(s => /^A6\b/.test(s.heading));

describe('financeOutageReason', () => {
  test('the real holiday notice gives the reopening date', () => {
    expect(financeOutageReason(NOTICE)).toBe('is closed for the holiday period and reopens Tuesday 5th January 2027');
  });
  test('an ordinary school page, an empty page, or another site\'s error is not an outage', () => {
    for (const html of ['<h1>Redriff Primary</h1><p>In year balance £1,000</p>', '', null, '<h1>There is a problem with the service</h1>']) expect(financeOutageReason(html)).toBeNull();
  });
});

describe('a state school while the finance service is closed', () => {
  test('the reader sees the closure and the date, never "only for state-funded schools"; the model is told not to draw a conclusion', async () => {
    const r = await runScenario('b1-redriff-primary', { stubs });
    const body = a6(r)?.body ?? '';
    expect(body).toMatch(/Financial Benchmarking and Insights Tool is closed for the holiday period and reopens Tuesday 5th January 2027/);
    expect(body).toMatch(/temporary closure/);
    expect(body).not.toMatch(/only available for state-funded schools|may not be published/);
    const quick = JSON.stringify(r.modelPayloads);
    expect(quick).toMatch(/Do not draw any conclusion about this school's finances/);
  }, SLOW);

  test('with the service working (the recorded pages) the note does not appear', async () => {
    const r = await runScenario('b1-redriff-primary');
    expect(a6(r)?.body ?? '').not.toMatch(/closed for the holiday/);
  }, SLOW);
});
