# Source tracking: where a visit came from

Built 2026-12-10 (owner: "build source tracking in", for the £1-a-day adverts and the 15 January admissions deadline). It tells a visitor who came from an advert (or any link you tag) from everyone else, and which campaign worked.

## What is recorded

On every page load the page reads, from the address the visitor arrived on:

| Field in the logs | Comes from | Example |
|---|---|---|
| `utm_source` | `?utm_source=` on the link | `facebook` |
| `utm_medium` | `?utm_medium=` | `paid` |
| `utm_campaign` | `?utm_campaign=` | `primary-deadline-jan` |
| `utm_term` | `?utm_term=`: for a Google search advert, the keyword that matched (Google fills it in with `{keyword}`; see below) | `choosing-a-primary-school` |
| `ref_host` | the NAME of the website that linked to us (the browser's referrer, host only: never the page, path or query) | `l.facebook.com` |

They are kept in memory for that visit only (no cookie, nothing in browser storage), sent with each analytics event and each question, cleaned by the server (letters, digits, `.`, `_`, `-`; spaces become hyphens; 40 characters, 60 for the campaign, 80 for the term; apostrophes are taken out of the term, so "is my child's school good" becomes `is-my-childs-school-good`; anything else is dropped), and written on the question's log line (`event = 'research_request'`) and on each event line (`event = 'feedback'`, with the action in `name`). A new event, `page_view`, is sent once per page load. All of it is under the feature `platform.analytics`: switch that off and nothing is sent or logged. The privacy notice says so (updated 10 December 2026).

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

## Which keyword brought the visit (Google Ads)

Google can put the keyword that triggered the advert into the link, for every ad, with the placeholder `{keyword}`. It works only in the campaign's **Final URL suffix** (Campaign > Settings > Campaign URL options), not in the ad's own Final URL:

```
utm_source=google&utm_medium=cpc&utm_campaign=primary-deadline-jan&utm_term={keyword}
```

Then every ad's Final URL must be the plain `https://schoolscanner.co.uk/` (no tags in it), or the tags are added twice. Google writes the matched keyword without its quotes or brackets, with spaces as `+` or `%20`; the page and the server turn it into hyphens (`"choosing a primary school"` and `[school comparison tool]` arrive as `choosing-a-primary-school` and `school-comparison-tool`). `{keyword}` is the keyword YOU bought that matched, not what the visitor typed, so it holds no personal information.

Questions and visitors by keyword:

```
fields coalesce(utm_term, 'none') as keyword
| filter event = 'research_request' and status = 'completed' and utm_source = 'google' and not ispresent(smoke)
| stats count(*) as questions, count_distinct(ip) as visitors by keyword
| sort questions desc
```

Clicks and cost per keyword are in Google Ads (Keywords). Put the two side by side: a keyword with many clicks and no questions is the one to pause (for example `eadmissions`, if it brings people looking for their council's login).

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

## Which price did visitors choose? (the paywall's fake door)

With `platform.paywall_fake_door` on, a choice among the offers is logged as an analytics event (`event = 'feedback'`, `name = 'unlock_interest'`) with the offer in the `section` field: `single` (one report, £1), `pack5` (5 for £4) or `pack40` (40 for £15). In CloudWatch Logs Insights, on the research function's log group:

```
fields @timestamp, section, branch, utm_source, utm_term
| filter event = 'feedback' and name = 'unlock_interest'
| stats count(*) as choices by section
| sort choices desc
```

Compare with the number of free answers shown (`research_request` lines with `tier = 'free'`) to see what share of readers chose any offer. Nothing is sold: it measures interest only.

## Leaving out our own traffic (owner and Claude)

Our visits, and Claude's live test calls, would otherwise count as visitors and questions. Lines from our own traffic are **marked** `internal: true` in the logs (never dropped), and the dashboard leaves out marked lines and the post-deploy smoke tests (`smoke`). A line is marked when either is true:

1. **The tag.** The visit or call is tagged `utm_source=internal`. Use this as your bookmark: `https://schoolscanner.co.uk/?utm_source=internal`. It works from any phone or network. The tag lives only in that visit (nothing is stored in the browser), so open the site from the bookmark each time. Claude sends the same tag on its own test calls.
2. **The address list.** The caller's address is in the repository variable `INTERNAL_IPS` (Settings > Secrets and variables > Actions > Variables; comma-separated, e.g. `203.0.113.7,2001:db8::1`; empty = none). The deploy passes it to the stack as the parameter `InternalIps` and on to the function as `INTERNAL_IPS`; apply a change with Actions > Test and Deploy > Run workflow on master. The addresses are never committed to the repository. Your own address: search "what is my IP" (it changes with your provider and differs on your phone). Claude's address changes between sessions, so rely on the tag for that.

The dashboard (template.yaml) filters every widget with `not ispresent(internal)` (and `not ispresent(smoke)` on the question widgets) and has a "Questions and visitors per day" widget. In your own Logs Insights queries add the same: `| filter not ispresent(internal) and not ispresent(smoke)`. Marks only apply to lines logged after the change: older lines are filtered by address in the query, for example `| filter ip not in ['203.0.113.7']`.

**The post-deploy smoke tests** send the `utm_source=internal` tag as well as the admin key (`__tests__/live/smoke.test.js`), so the dashboard leaves them out even if the GitHub secret `SMOKE_ADMIN_KEY` does not match the site's admin key (then the `smoke` mark is not applied). To see the technical lines again, delete the `and not ispresent(internal)` and `and not ispresent(smoke)` parts from a widget's query: nothing is removed from the logs.

**What the dashboard shows** (all without our own traffic): requests per day, by status and by branch, latency, recent questions, questions and visitors per day, visits per day (page loads), feedback submissions per day (the feedback form only), section thumbs (thumbs only), bottom-form submissions, and the price chosen at the fake door. Analytics events (page views, button clicks) are no longer counted as "feedback".

