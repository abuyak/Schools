# Google Ads: the campaign and the Google tag

Set up by the owner on 2026-12-10, with Claude walking through each screen. Companion to `docs/source-tracking.md` (how visits are told apart in our own logs).

## The campaign (settings chosen)

| Setting | Choice | Why |
|---|---|---|
| Campaign type | **Search** (not Performance Max, which was pre-selected and "Recommended") | Performance Max spreads a small budget over Display, YouTube, Discover and Gmail, and its AI-picked "search themes" included "scanner", "housing market" and "property search" |
| Goal | Page view (website traffic) | The aim is visits; there is no sign-up, contact form or lead form |
| Bidding | **Clicks** (maximise clicks), maximum cost per click about £0.80 | No conversion tracking, so "Maximise conversions" has nothing to learn from |
| Budget | **£1.00 a day** (about £7 a week; Google may spend up to about double on a day, balanced over the month, so at most about £30 a month) | The owner's choice |
| Location, language | England, English; "Presence" targeting | The data is for England only |
| Networks | Google Search only: Search Partners and Display Network **off** | |
| Audience segments | none; "Observation" (the default) | Do not narrow reach at this budget |
| Final URL, and Final URL suffix | Final URL: the plain `https://schoolscanner.co.uk/`. **Final URL suffix** (Campaign > Settings > Campaign URL options): `utm_source=google&utm_medium=cpc&utm_campaign=primary-deadline-jan&utm_term={keyword}` (the first version had the tags in the Final URL and no keyword; `{keyword}` works only in the suffix. Never in both places, or the tags are added twice) | Tags the visit, and says which keyword brought it: `docs/source-tracking.md` |
| Billing | Diligent QA Limited, Apollo House, Hallam Way, Whitehills Business Park, Blackpool, FY4 5FS (the registered office on Companies House) | |

Business description (Google proposed an AI-written one that promised "absolute confidence" and "certainty" and said "any UK school"; replaced): *School Scanner checks schools in England against official records: Ofsted, exam results and local data in plain English. Compare two schools, or see the schools around a postcode.* Products: school information, school comparison, Ofsted ratings (not "K-12" or "Product Reviews & Price Comparisons").

## Keywords (phrase match in quotes, exact in brackets)

`"choosing a primary school"`, `"how to choose a primary school"`, `"which primary school to choose"`, `"compare primary schools"`, `"compare two schools"`, `"primary school comparison"`, `"check school ofsted rating"`, `"school ofsted report summary"`, `"is my child's school good"`, `[school comparison tool]`, `"primary school ofsted rating"`, `"school performance checker"`, and (added by the owner 2026-12-10) `[eadmissions]`, a test: people searching it are probably after their council's online application login, so judge it by `utm_term` against questions asked (docs/source-tracking.md) and pause it if it only brings clicks.

Left out on purpose: "schools near me", "best … near me", "grammar schools near me" (broad, the most expensive per click, and "best" promises a ranking we do not give) and the "application deadline" phrases (people searching those want their council's application form).

## Negative keywords (campaign level, broad match)

- Wrong country: scotland, wales, northern ireland, ireland, dublin, usa, america, canada, australia, international
- Jobs: jobs, job, vacancies, teacher, teaching assistant, salary, recruitment, careers, supply
- Not what we offer: apply, application form, portal, login, appeal, appeals, waiting list, catchment, criteria, fees, bursary, scholarship
- Exams and tutoring: tutor, tutoring, 11 plus, 11+, past papers, practice, worksheets, sats, games, activities
- Other ages and levels: nursery, preschool, pre-school, childcare, daycare, college, university, degree, apprenticeship, courses
- Shopping and everyday: uniform, shoes, bags, stationery, term dates, holidays, closure, strike, snow
- Property: for sale, to rent, estate agent, property, houses, flats

After the first week, read Google Ads > Insights > Search terms and add anything irrelevant that triggered an ad.

## Ad text (headlines up to 30 characters, descriptions up to 90)

Headlines: Check Any School in England · Ofsted, Results & Area Data · Primary Applications: 15 Jan · Compare Schools Side by Side · Plain-English School Check · Official Data, Sources Cited · Free School Check Tool · Choosing a Primary School?
Descriptions: *Ofsted, exam results and local data for any England school, in plain English.* · *Compare two schools or check an area by postcode. Every figure shows its source.* · *Applying by 15 January? See how nearby primary schools really compare.* (Primary school applications in England close on 15 January.) Do not pin any headline.

## The Google tag Google gave the owner (STORED, NOT INSTALLED)

Google generated this snippet for the account (the Tag Manager container id is not a secret: it is visible in the page source of any site that uses it):

```html
<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-NT2GW55T"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
</script>
```

**It is deliberately not on the site.** Putting it there would:
- contradict the privacy notice, which says no cookies, nothing stored in the browser, and "we do not put advertising or third-party tracking services on this site";
- need a consent banner first (UK cookie rules: a Google tag sets cookies and sends visitor data to Google), and a rewritten notice;
- be blocked by the site's content security policy (`script-src 'self'`, in `template.yaml`), which would have to be loosened for `googletagmanager.com`;
- add a third party's script to every page.

It is not needed to measure the £1-a-day test: our own source tracking records the `utm_` tags and the referring site on each visit and question, and counts questions by source. Install the tag only if a later decision (for example Google conversion bidding once there is a paid conversion) outweighs those costs, and then as its own reviewed change: the notice and a consent banner first. Note this snippet is the `gtag` form with a Tag Manager id; a real Tag Manager install also has a `<noscript>` part and a different head script, so check what Google asks for at that point.
