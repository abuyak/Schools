# Source tracking: where a visit came from

Built 2026-12-10 (owner: "build source tracking in", for the £1-a-day adverts and the 15 January admissions deadline). It tells a visitor who came from an advert (or any link you tag) from everyone else, and which campaign worked.

## What is recorded

On every page load the page reads, from the address the visitor arrived on:

| Field in the logs | Comes from | Example |
|---|---|---|
| `utm_source` | `?utm_source=` on the link | `facebook` |
| `utm_medium` | `?utm_medium=` | `paid` |
| `utm_campaign` | `?utm_campaign=` | `primary-deadline-jan` |
| `ref_host` | the NAME of the website that linked to us (the browser's referrer, host only: never the page, path or query) | `l.facebook.com` |

They are kept in memory for that visit only (no cookie, nothing in browser storage), sent with each analytics event and each question, cleaned by the server (letters, digits, `.`, `_`, `-`; spaces become hyphens; 40 characters, 60 for the campaign; anything else is dropped), and written on the question's log line (`event = 'research_request'`) and on each event line (`event = 'feedback'`, with the action in `name`). A new event, `page_view`, is sent once per page load. All of it is under the feature `platform.analytics`: switch that off and nothing is sent or logged. The privacy notice says so (updated 10 December 2026).

## Tagging a link

Add the three tags to the address you put in the advert or post:

```
https://schoolscanner.co.uk/?utm_source=facebook&utm_medium=paid&utm_campaign=primary-deadline-jan
```

Use lower-case words with hyphens; keep the same spelling every time (`facebook` not `Facebook` and `fb` mixed), because each spelling is counted separately. Suggested names:

| Where | `utm_source` | `utm_medium` |
|---|---|---|
| Facebook or Instagram advert | `facebook` or `instagram` | `paid` |
| A post in a parent group | `facebook` | `group` |
| Google advert | `google` | `cpc` |
| A newsletter or PTA email | `pta-newsletter` | `email` |
| Your own post or message | `owner` | `social` |

For the **15 January primary admissions deadline** use one campaign name for everything about it, for example `utm_campaign=primary-deadline-jan` (and `secondary-offers-mar` for 1 March). Then one query shows the whole campaign across every source.

A visitor from an untagged link still shows `ref_host` (the site that linked to you). A visitor who typed the address or used a bookmark has none: that is "direct".

## Reading it: CloudWatch Logs Insights

CloudWatch > Logs Insights > the research function's log group (it contains `ResearchFunction`), London region.

Visitors and questions by source (leaving out the deploy tests):

```
fields coalesce(utm_source, ref_host, 'direct') as source
| filter event = 'research_request' and status = 'completed' and not ispresent(smoke)
| stats count(*) as questions, count_distinct(ip) as visitors by source
| sort questions desc
```

One campaign across every source:

```
fields coalesce(utm_source, 'none') as source
| filter event = 'research_request' and status = 'completed' and utm_campaign = 'primary-deadline-jan'
| stats count(*) as questions, count_distinct(ip) as visitors by source
```

Visits that did not ask a question (the page_view events), by source: how many came versus how many asked:

```
fields coalesce(utm_source, ref_host, 'direct') as source
| filter event = 'feedback' and name = 'page_view'
| stats count(*) as visits, count_distinct(ip) as visitors by source
| sort visits desc
```

(`visits` counts page loads and `visitors` counts different addresses; the address is on these lines while the feature `platform.log_ip` is on, as it is today.)

Only lines logged after this was deployed carry the fields.

## Limits

- A visitor who blocks the referrer or arrives from an app that hides it has no `ref_host`; tagged links still work.
- One person on two networks counts twice in `visitors`, and one shared network counts once (it is the IP address).
- Nothing here follows a person across visits (nothing is stored), so a visitor who comes back another day is a new visit.
