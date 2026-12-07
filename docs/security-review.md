# Security review (2026-12-07)

Delivery card: "Security hardening: review and fix the public site, the API, the account and the domain".
This is a review of what the repository shows. Anything that lives only in the AWS account (settings nobody has committed) is
listed in "Needs the owner's eyes", because it cannot be checked from the code. Status: **pass** (fine as it is), **fixed**
(changed in a merged pull request), **proposed** (a pull request that touches `template.yaml`, left open for the owner's yes),
**owner** (only the owner can check or change it), **parked** (a decision to leave it, with the reason).

## The public API (Lambda Function URL)

| # | Item | Finding | Status |
|---|---|---|---|
| 1 | The URL is open to the internet (`AuthType: NONE`) | By design: the page calls it from the browser, so there is no secret the page could hold. CORS only stops *other web pages* from reading answers; a script can call the URL directly. What protects the money is below (2, 3). | pass (by design) |
| 2 | Cost cap | 10 answers per visitor and 500 per site per UTC day, counted before any lookup or model call; at most 20 Lambdas at once (`ReservedConcurrentExecutions`). | pass |
| 3 | The site-wide cap can be used up by one script | A script that calls from many addresses can use the 500 answers and so switch the product off for the day (a denial of service on our own product, not a cost problem). A web application firewall rule (per-address rate limit) would stop it before the Lambda; it costs about $5 a month plus per-request fees. | parked: decide when there is traffic worth protecting; card stays open |
| 4 | Admin key (`_adminKey`) | It unlocks a feature set, a model, a prompt file, debug output and no daily limit. It was compared with `===`; now compared in constant time, and never when no key is set. Prompt file names are restricted to `[\w\s()-]+.md` (no path tricks). | **fixed** (`admin-key.js`, 4 tests) |
| 5 | Input checks | Branch must be one of the known ones, the question is required and at most 600 characters, school names at most 100, a school name sent by the page is cleaned. | pass |
| 6 | Model output on the page | Rendered through the page's own markdown renderer; the browser suite includes a hostile answer (`<img onerror>`, `javascript:` links) that must stay inert. The page's content security policy (`script-src 'self'`) is a second wall. | pass |
| 7 | Prompt injection through the question or the "what matters" box | The model can only write text that the page escapes; it has no tools that act on the account (web search only, and no secrets in its context). The worst case is a silly answer to the visitor who asked for it. | pass |
| 8 | CORS lists | `localhost:8080` and `127.0.0.1:8080` were in the production list (the retired local server) and the allowed methods were `*`. | proposed (PR "Security headers and CORS"; template change) |

## Secrets

| # | Item | Finding | Status |
|---|---|---|---|
| 9 | OpenAI key, admin key | Read from AWS Systems Manager parameters **of type String** and copied into the Lambda's environment variables at deploy time. That means both are readable in plain text by anyone who can open the Lambda configuration or the CloudFormation stack parameters. They should be `SecureString` parameters read by the Lambda when it starts (and cached). That is a code change plus a role permission plus changing the two parameters; it needs care and a live check. | parked as its own card (below); owner decides when |
| 10 | Trello key and token | Passed by CI as secrets, `NoEcho`, never logged. A separate card already covers one token per use and rotation. | pass; open card stays |
| 11 | No secrets in the repository | `.gitignore` and the history show no keys; contract tests use no credentials. | pass |
| 12 | Dependencies | `npm audit --omit=dev`: 0 vulnerabilities today; CI already runs `npm audit --audit-level=high`. | pass |

## The site (CloudFront and the page)

| # | Item | Finding | Status |
|---|---|---|---|
| 13 | Headers | Already set: HSTS (one year, subdomains), no sniffing, no framing (`X-Frame-Options: DENY`), referrer policy, and a content security policy that allows only the site itself and the API. Missing: `Permissions-Policy` (switch off camera, microphone, location, payment, USB), `Cross-Origin-Opener-Policy`, CSP `frame-ancestors`. `X-XSS-Protection` is deprecated and removed by current browsers. | proposed (same PR as 8) |
| 14 | HSTS preload | Not requested. Preload is a one-way commitment for the whole domain (hard to undo) so it should be a decision, not a default. | parked |
| 15 | The page reaches only the API | `connect-src 'self' https://*.lambda-url.eu-west-2.on.aws`: any Lambda URL in London, not only ours. Tightening it to our own URL means a template parameter and a redeploy whenever the URL changes. | parked (low risk: the page's own script is the only thing running) |
| 16 | `api-docs.html` | Marked `noindex`, disallowed in `robots.txt`. It is documentation only. | pass |

## The website bucket

| # | Item | Finding | Status |
|---|---|---|---|
| 19 | The bucket is public and the site can be read straight from S3 | Everything in `school-scanner-web` is world-readable (bucket policy `Principal: "*"`, Block Public Access off). Nothing secret is in it (the deploy copies `web/` and leaves out `admin/`), so today this exposes nothing that is not already on the site. The harm is: (a) the same pages are served from three S3 addresses without the security headers or a custom domain (a visitor or a search engine can land on a copy that CloudFront's protections do not cover; the page's canonical link tells Google which copy counts, which is why it matters that the link is there); (b) anything ever put in that bucket by mistake is public at once; (c) any future protection placed at CloudFront (a password on a test site, a firewall) can be walked around by going to S3. The standard fix is a private bucket that only CloudFront may read (an origin access control, OAC): Block Public Access on, the bucket policy replaced by one that names this distribution. The distribution is not in `template.yaml`, so it is a set of console steps by the owner (about 15 minutes; no downtime if done in the right order); the order is in the delivery card. | **fixed 2026-12-07 evening** by the owner in the console (steps below); checked from outside: the three S3 addresses now answer 403, and the site, sitemap, robots.txt and scripts load on all three site addresses, including two files that were not in CloudFront's cache (a "Miss from cloudfront" answered 200 from the private bucket) |

## Logs and privacy

| # | Item | Finding | Status |
|---|---|---|---|
| 17 | Personal data in logs | The question text (first 200 characters) is logged; the visitor address is only used as a hash for the counter and is not logged. Feedback logs the email only if the visitor typed one. The privacy notice is still a draft (`docs/privacy-notice-DRAFT.md`) and the page's own sentence says "No personal information is collected"; a question can contain personal details a parent types, so that sentence should be softened when the notice is published. | open: note on the privacy-notice work |
| 18 | Log retention | CloudWatch keeps Lambda logs forever unless a retention is set. Setting 90 days is one console change (or a `LogGroup` in the template, which fails if the group already exists, so not done blind). | owner |

## Needs the owner's eyes (AWS account and domain; not visible from the code)

These are quick checks in the console. If any is not as described, tell me and I will say how to fix it.

1. **Root user has MFA**, and daily work is done with a separate user (IAM Identity Center or an IAM user), not root. IAM > Dashboard shows "Add MFA for root user" if it is missing.
2. **Spending limits.** (a) *AWS*: **done**: the account has "My Monthly Cost Budget", US$10 a month, healthy, $0.77 spent so far (the owner's screenshot, 2026-12-07). Check that it emails you (open it > Alert thresholds: at least one alert at 80% or "forecasted 100%" with your address). (b) **OpenAI, which is where the real money goes and which an AWS budget cannot see**: at 1.5 to 5.5 US cents an answer, the 500-a-day cap allows $7.50 to $27 a day (up to about $800 in a month if every day hit the cap). In the OpenAI dashboard set a **monthly spend limit** (Settings > Limits) with an email alert below it, so a surprise stops at a number you chose. Tell me the limit you pick and I will make the site say "back tomorrow" instead of an error if OpenAI refuses.
3. **The website bucket (`school-scanner-web`) is not public**: **done, 2026-12-07** (it was public; it is now private, only this CloudFront distribution may read it). What was done: the distribution's origin changed from the S3 website address to the bucket address with an origin access control; the bucket policy replaced by the CloudFront-only statement; Block all public access on. Originally: **checked by the owner, 2026-12-07: it IS public** ("Block all public access" is Off; the bucket policy `PublicReadGetObject` allows anyone to read every object). Confirmed from here: `https://school-scanner-web.s3.eu-west-2.amazonaws.com/index.html`, the `s3.amazonaws.com` form and the `s3-website` address all return the page, with none of the security headers CloudFront adds. See item 19.
4. **The deploy role** (the one named in the GitHub secret `AWS_DEPLOY_ROLE_ARN`): its trust policy should name only this repository and the `master` branch (`repo:abuyak/Schools:ref:refs/heads/master`), not `*`. Pull-request runs must not be able to assume it. (The workflow only needs the role for the deploy job, which runs only on master.)
5. **Domain**: Route 53 > Registered domains > schoolscanner.co.uk: auto-renew ON, transfer lock ON. DNSSEC is optional (Route 53 > the hosted zone > DNSSEC signing); skip unless wanted.
6. **Email on the domain**: none exists yet. When it does, add SPF, DKIM and DMARC records so nobody can send mail as you; I will give the exact records then.
7. **Log retention** (item 18).
8. **Trello and GitHub accounts have two-step sign-in on**: they hold the feedback and the code.

## What was done and what is left

* Fixed and merged: item 4 (constant-time admin key).
* Proposed, not merged because it edits `template.yaml` (needs the owner's yes): items 8 and 13.
* New cards: "Make the website bucket private (CloudFront origin access control)" (item 19) and "Move the OpenAI and admin keys to SecureString parameters read at start-up" (item 9) and, as notes on existing cards, the privacy sentence (item 17).
* Parked with reasons: 3, 14, 15.
