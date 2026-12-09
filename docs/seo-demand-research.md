# Demand for school-choice searches: first pass (public research)

Written 2026-12-05 for the delivery card "Research demand for school-choice searches ... to tailor SEO". **Status: a first pass from public web research only.** It contains no search-volume numbers: those come from Google Keyword Planner and Google Trends (the owner runs them) and, after launch, Search Console. Evidence and guesses are kept apart below; anything marked *hypothesis* has not been measured.

## What the evidence says

- **Parents trust Ofsted.** A 2025 YouGov poll for Parentkind (1,090 parents) found 79% trust what Ofsted says in inspection reports; Ofsted's own annual parent surveys (2016 to 2021) show a majority trusting its ratings.
- **League tables are used by a minority.** A NASUWT survey of 1,019 parents found 29% look at league tables when choosing; an older Tes report put reading the inspection report (36%) ahead of league tables (28%); London parents consult tables more (43% against 26% elsewhere). Several of these results are undated: treat as indicative.
- **Location and local reputation decide a lot.** A Bath University study found parents relied on location and relationship with the community when choosing secondary schools. This points at "near me" and catchment intents.
- **Catchment areas move every year**, because a catchment is set by the address of the last child offered a place: parents re-check around each deadline.
- **Planning starts early.** In a Which?/Santander survey 26% of parents said they began thinking about school options when expecting or soon after the birth: a long lead time before any application.
- **Policy news moves searches.** After the 2024 election and the VAT-on-fees proposal, a study reported large percentage rises in searches for top state secondary schools (percentages only; the absolute numbers may be small).
- **Not found:** how parents search online (which sites, which phrases), and any catchment-specific search data.

## Who answers it today

| Service | What it offers | Note |
|---|---|---|
| GOV.UK Find and compare schools | Official, free: performance, attainment, near you | A forum post says comparing is harder since Covid: check |
| School Guide | Paid; says it holds 34,000 schools; side-by-side comparison, catchment maps, parent reviews | Reach claims are its own marketing |
| FindMySchool | Search by name, postcode or map; compare list | England |
| AllSchools | Compare up to three schools; "best 3" pages by region and phase | |
| Good Schools Guide | Reviews (a forum describes the reviewed schools as paying to be included); catchment maps | Anecdotal |
| Mumsnet threads | Parents asking each other; one thread asks for free alternatives to Locrating | |
| Rightmove / Locrating | Rightmove uses school data (no school checker found); Locrating not verified | |

*Hypothesis (unverified):* the gap is a plain-language "does this suit my child" answer that joins official figures with area context in one place, not another table of numbers.

## The admissions calendar (England)

Verified from councils' pages for the 2026 round: secondary applications close **31 October**, offers are sent on **1 March** (the next working day if it falls on a weekend: in 2026 it was 2 March); primary applications close **15 January**, offers on **16 April** (or the next working day). Appeals follow the offers.

For the September 2027 intake the dates follow the same pattern (the weekdays below are my calendar arithmetic: councils publish their own, check before relying on them): secondary closed 31 October 2026; **primary applications close Friday 15 January 2027** (about six weeks from this note); secondary offers Monday 1 March 2027; primary offers Friday 16 April 2027. *Hypothesis:* search interest peaks in September to October (secondary), December to January (primary) and around the two offer days and the appeals after them; check in Google Trends.

## Keyword themes to test (none measured)

- **Evaluate a school:** "[school] ofsted", "is [school] a good school", "[school] reviews", "[school] league table".
- **Compare:** "[school] vs [school]", "compare schools near me".
- **Area:** "best primary schools in [town]", "schools near [postcode]", "catchment area checker", "school catchment map [town]".
- **Admissions:** "school appeal how to", "didn't get first choice school", "school waiting list chances".
- **Early research:** "how to choose a primary school", "is ofsted outstanding important".

## Measured by the owner: Google Keyword Planner (2026-12-09)

Monthly searches, as Google's Keyword Planner shows them (ranges, not exact numbers; copied from the owner's screenshot, so this is only the rows visible there):

| Search | Monthly searches |
|---|---|
| schools near me | 100k - 1m |
| primary schools near me | 10k - 100k |
| secondary schools near me | 10k - 100k |
| grammar schools near me | 10k - 100k |
| private schools near me | 10k - 100k |
| school admissions | 10k - 100k |

What these say: the biggest demand is "near me", a location search, and the school types people add (primary, secondary, grammar, private). These are broad head terms that well-known sites and map results hold, so a home page alone will not rank for them; they are the demand around the area path (Branch 3), and the second tier "[type] schools in [town]" is where a new site can compete. "school admissions" is Branch 4, which is switched off today: do not put it in the page wording until the branch is live. The product takes a postcode or an area name, not the visitor's location, so "near me" wording needs either a "use my location" button or wording such as "near a postcode".

## What this suggests for SEO (hedged)

1. Searches for one named school are answered first by Ofsted, GOV.UK and the ranking sites: hard to win without something clearly different.
2. Area, "how to choose" and admissions-explainer queries are where a helpful tool and plain-language pages could earn links; per-school landing pages are a separate product decision.
3. Timing: the primary deadline (15 January) and offer day (16 April) are the next peaks; secondary comes back in September 2027.
4. A real domain and Search Console come first (verified with a DNS record, no code on the page); they replace these guesses with real queries and impressions.

## Next steps

1. Owner: run the themes above through Google Keyword Planner (free with an Ads account) and Google Trends (UK); Claude can prepare the list of terms to paste.
2. After the domain is live: Search Console and Bing Webmaster Tools.
3. Our own visitors: aggregate counts by path and most-asked school names from the existing analytics (no personal data). Adding Google Analytics would add cookies, which the page has none of today: not recommended while the privacy notice is parked.

## Sources

- [Ofsted Annual Parents Survey](https://www.gov.uk/government/publications/annual-parents-survey) and its [2020 report](https://assets.publishing.service.gov.uk/media/5f0df31b3a6f4003817690df/Ofsted_Parents_Annual_Survey_2020.pdf)
- [Tes: league tables, middle-class concern](https://www.tes.com/news/league-tables-middle-class-concern); [SEC-ED: parents ignore league tables](https://www.sec-ed.co.uk/content/news/parents-ignore-league-tables-when-choosing-a-school-for-their-children)
- [GOV.UK: Find and compare schools](https://www.gov.uk/find-compare-schools-colleges); [School Guide](https://www.schoolguide.co.uk); [FindMySchool](https://findmyschool.uk/compare); [AllSchools](https://www.allschools.co.uk); [Mumsnet thread on school review websites](https://www.mumsnet.com/talk/education/4921008-school-review-websites)
- [GOV.UK: how to apply for a school place](https://www.gov.uk/schools-admissions/how-to-apply); council timetables: [Liverpool](https://liverpool.gov.uk/schools-and-learning/school-admissions/closing-date), [Brent](https://www.brent.gov.uk/en/education-schools-and-learning/school-admissions/apply-for-a-secondary-school-place), [York](https://www.york.gov.uk/SchoolAdmissionsKeyDates), [Torbay](https://www.torbay.gov.uk/schools-and-learning/admissions/primary-application-timetable)
- [Consultancy.uk: change of government boosts interest in state schools](https://www.consultancy.uk/news/38002/change-of-government-boosts-interest-in-state-schools); [Hamptons: catchment areas](https://www.hamptons.co.uk/guides/school-guide/catchment-areas); [Good Schools Guide: catchment maps](https://www.goodschoolsguide.co.uk/about/catchment-maps-explained)
