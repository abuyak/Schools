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

One DynamoDB row per purchase (a new table in the same stack, like the daily counters): hash of the code, plan (single report, 5-pack, 40-pack), credits left and when they expire, Stripe reference, email (for the restore link), created.

- **Spending a credit** is one atomic conditional update ("subtract one only if more than zero"), the technique `rate-limit.js` already uses, so two requests at once cannot overspend.
- **One credit buys one report, not one click.** Every free answer carries a short-lived signed answer reference. Unlocking spends a credit for that reference once; reopening or refreshing the same report does not charge again.
- **A daily cap per purchase code** (for example 50) protects the OpenAI bill if a code is shared; the site-wide cap stays.
- The existing per-visitor daily limit (by scrambled IP) stays for free answers.

## How paid content is kept back (changed 2026-12-10)

**The paid text does not exist until someone unlocks.** The owner's rule (2026-12-10): "run only government searches and the cheap model before the paywall; everything else after". A free answer is the government lookups, the small summary model call (no web search) and every table built by code. The big model call (full model, web search; it writes every paid section) runs only when the visitor unlocks. So there is nothing to hide, leak or copy, and a free answer is quicker (about 10 seconds instead of 35) and costs a fraction of the 4 pence.

- Code: `functions/research/paywall.js` (token, tier decision, free answer body), the two `tier === 'free'` returns in `index.js`, the unlock button in `web/app.js`.
- **The unlock token.** A free answer carries `unlock.token`: signed (HMAC, key derived from `ADMIN_KEY`, never sent to the page), bound to the branch and the question (a hash, not the text), valid for a day, with its own random id. The unlock request sends the same question and the token; the server checks it and runs the full pipeline from scratch (government lookups and the small call again; about 0.3 pence and a few seconds, to be optimised by reusing the free answer's header). The page keeps the header the reader already read and swaps in the full sections. No `ADMIN_KEY` means no token (fails closed).
- **No server table yet.** This needs no change to `template.yaml`. Step 3 (credits) adds the table for credits and records the token id so one credit buys one report and a refresh does not charge twice.
- `platform.paywall` turns the split on (Branches 1 and 2; Branch 3 next; Branch 4 is left alone). `platform.paywall_test_unlock` (child) adds a free unlock button: the test site's stand-in for buying. Admin-keyed requests are never limited to the free answer (smoke tests, evals).
- **Branch 3 (an area)** is split too (2026-12-11): the free answer is ONE small call (no web search, no tool use; `AREA_QUICK_TAKE_INSTRUCTIONS` plus the data blocks only) that writes the title and the short summary, the tables built by code (nearby schools, where to look first, the area data, sources) and the scorecard and verdict COMPUTED from the table, the same as in the full answer. The model-written sections (the Direct Answer section, strengths and weaknesses, tradeoffs, next moves, the area assessment) and the tailoring columns and ranked list come with the unlock.
- Still to decide: how much of the code-built government data stays free (the owner thinks the free answer shows too much and needs to tempt people to pay). One list, to be changed like `PAID_TITLES`.

## Build order

0. Done: the tint (`platform.paywall_preview`).
1. The free/paid split under `platform.paywall`: free answer = lookups + small call + code tables, research only on unlock (Branches 1 and 2 first, then 3); on the test site, with a test-only free unlock (`platform.paywall_test_unlock`). **Optimisation 5 below is now part of this step.**
2. Built 2026-12-11 (`platform.paywall_fake_door`): the free answer shows the three offers as buttons; a choice is counted (analytics event `unlock_interest`, the offer's id in the event's `section` field) and the page says plainly that nothing is on sale and nothing was charged. The prices live in one list (`PRICE_OPTIONS` in `paywall.js`) and come to the page with the answer, so changing a price needs no page change. Count them with the query in docs/source-tracking.md. Originally: an unlock button with three prices (one report £1, 5 reports £4, 40 reports £15; owner's decisions 2026-12-10: no unlimited pass, because 40 caps our worst-case cost at about £1.60, and round prices, no .99) that only counts which one is clicked; no payment.
3. Purchase codes, credits and the restore email, with Stripe in test mode.
4. Real payment, on the test site first; then the real site.
5. Done as part of step 1: research only on unlock. Left: reuse the free answer's header on unlock instead of running the small call again.

Needs from the owner later: a Stripe account in the company's name and its keys through the secure form (never in chat), an email-sending service, and a privacy-notice update.

## Prices (owner's decisions, 2026-12-10)

One report £1; 5 reports £4 (80p each); 40 reports £15 (about 37p each), valid for 12 months, said plainly on the price line. No unlimited pass. A full answer costs us about 1.2 to 4.3 pence (OpenAI; AWS is about 0.03 pence), so the worst case for 40 is about £1.60 against £15. Stripe takes about 1.5% plus 20p per card payment (about 22p on £1, 26p on £4, 42p on £15), which is why 50p is a poor price for one report. The per-code daily cap stays (10 to 15 a day). Printing or saving as PDF is a possible later perk of the unlocked report (a print stylesheet and a button, no PDF generator); white labelling is a separate ticket.

## What stays free (owner's decisions, 2026-12-11)

The free answer showed too much, and has to tempt people to pay. One list decides what the code-built tables hold back: `LOCKED_FREE_TITLES` in `paywall.js` (by branch, by the plain title the reader sees). Held-back sections are not sent at all in the free answer; their titles are sent as `locked` and the page lists them under what the full report adds ("Crime & Safety (the official figures)"). The unlock brings them.
- **Branch 3 (an area): decided.** Free: the nearby-schools table, "Where to look first", the wishes lines, the sources. Held back: Area Profile, Crime & Safety, Housing, Connectivity. Switch `platform.paywall_free_area_figures` (child of `platform.paywall`, default off) keeps them free instead.
- **Branches 1 and 2: undecided** ("I'll do this later"). All their tables are free until the owner picks a level; the question and its options are in the delivery card "Paywall: hide more of the government data".

## What the full report really contains (critical review, 2026-12-12)

Read from two real full reports (Reigate School, Redriff Primary). Worth paying for: the plain-English reading of the official figures (what stands out: the deficit, the gaps, Ofsted's improvement points), who thrives here and who should look elsewhere, and what the school says about clubs, music and sport. Partly: admissions pointers (right pages and routes, but not how hard it is to get in). Weak: "what parents say" (the research found little outside the school's own site) and "where pupils go next" (empty for primaries). So the list under the free answer (`PREMIUM_POINTS` in `paywall.js`) promises only what the reports contain, a research section that finds nothing writes `NO_FINDINGS` and is left out of the report, search-results pages are never shown as sources, and the model is told today's date so a past open day is not presented as the next one. Open: Oxford and Cambridge admissions data we already hold (not used yet), school-level absence (missing since the move to the new DfE statistics service), outside voices beyond Parent View: see the delivery board.

