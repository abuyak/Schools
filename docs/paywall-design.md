# Paywall design

Agreed with the owner 2026-12-10 (identity chosen by click). Built in the order below, on the test site first (docs/test-environment.md), never straight to the real site.

## What is free and what is paid

Free: the header (title, summary, verdict, scorecard), every table built by code (official record, nearby schools, shortlist, area data), the area branch's Direct Answer and the source lists. Paid: the sections the main model writes from the data (`PAID_TITLES` in `functions/research/section-titles.js`; a test makes every model-written section paid or deliberately free). The preview tint (`platform.paywall_preview`) already shows the line.

## Who is a customer

**Purchase code plus an emailed restore link** (owner's choice). No password, no sign-up before paying.

1. Payment (Stripe Checkout, later) succeeds. Stripe gives us the email and a payment reference. The server creates a long random purchase code and stores only its hash.
2. The browser keeps the code (device storage) and sends it with each unlock. A purchase code the customer bought is "strictly necessary" for the service they asked for, but the privacy notice must say so.
3. The customer gets an email with a "restore my credits" link, which puts the code back in a new browser. Without this, clearing the browser loses what was paid for.
4. The email is personal data: privacy notice update, retention stated, ICO fee check, and an email-sending service with DKIM (today's mailbox only forwards incoming mail).

## Holding the count

One DynamoDB row per purchase (a new table in the same stack, like the daily counters): hash of the code, plan (single report, 5-pack, season pass), credits left or the date a season pass ends, Stripe reference, email (for the restore link), created.

- **Spending a credit** is one atomic conditional update ("subtract one only if more than zero"), the technique `rate-limit.js` already uses, so two requests at once cannot overspend.
- **One credit buys one report, not one click.** Every free answer carries a short-lived signed answer reference. Unlocking spends a credit for that reference once; reopening or refreshing the same report does not charge again.
- **A daily cap per purchase code** (for example 50) protects the OpenAI bill if a code is shared; the site-wide cap stays.
- The existing per-visitor daily limit (by scrambled IP) stays for free answers.

## How paid content is kept back

Under `platform.paywall` the server returns the free sections plus, for each paid section, only its title and a "locked" marker, never its text. The paid text is held server-side against the answer reference (a short-lived table row, expires after a day) and sent only by an unlock call that has spent a credit. So there is nothing in the free response to read or copy. Hiding with CSS would not be a paywall.

Later optimisation (not first): run the second model call (web research, the expensive one) only when someone unlocks, so a free answer costs a fraction of today's 4 pence.

## Build order

0. Done: the tint (`platform.paywall_preview`).
1. The free/paid split on the server under `platform.paywall`, held-back sections, locked markers; on the test site, with a test-only free unlock so testers can see the paid text.
2. Fake door: an unlock button with three prices (single £1, 5-pack £4, season pass £14.99) that only counts which one is clicked; no payment.
3. Purchase codes, credits and the restore email, with Stripe in test mode.
4. Real payment, on the test site first; then the real site.
5. Optimisation: research only on unlock.

Needs from the owner later: a Stripe account in the company's name and its keys through the secure form (never in chat), an email-sending service, and a privacy-notice update.
