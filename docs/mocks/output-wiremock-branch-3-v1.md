# Branch 3 Area Search Wiremock — v1

Check an area from a school-choice perspective. Part A is AI-written (school landscape).
Part B is server-rendered (deterministic area data). Part C is AI-written (verdict).

**Order rationale:** Parents see schools first (Part A), area context second (Part B),
verdict last (Part C). Same flow as Branch 1/2: primary content first, supporting data after.

**Data sources:** `imd` = IMD 2025/2019 from findthatpostcode.uk. `ons` = ONS income
estimates FYE 2018. `lr` = Land Registry Price Paid. `n` = Nomis Census 2021.
`cr` = Crystal Roof (temp — see TD-001).

---

## Section order

```
A1. Direct Answer                  ← AI paragraph: "strong for state/private/both/limited"
A2. Nearby Schools                 ← server table: every open school within a mile, sorted and banded (2026-12-01)
A3. Quick Comparison Grid          ← AI lightweight table (Academic | Access | Fit | Flag)
A4. Area Strengths & Weaknesses    ← AI narrative
B1. Area Profile                   ← server table (IMD, income, ethnicity, qualifications)
B2. Crime & Safety                 ← server table (crime rate, trend)
B3. Housing                        ← server table (buy vs rent, property type breakdown)
B4. Connectivity                   ← server table (nearest stations, commute anchors)
B5. Area Assessment                ← AI critical reading of B1-B4
C1. Area Scorecard                 ← AI dimension ratings
C2. Tradeoffs & Risks              ← AI bullets
C3. Best Next Moves                ← AI bullets
C4. Sources                        ← AI source list
```

Part A and C are AI-written. Part B is server-rendered (deterministic).
There are no "Observations" sections in Branch 3.

---

## Part A — School Landscape (AI)

### A1. Direct Answer

AI-written. One short paragraph stating a clear judgement.

```
Southwark is **strong for state schools**, with several outstanding primaries
and good secondary options within catchment distance. Private options are
present but limited compared to neighbouring boroughs. The area works well
for families prioritising state education with decent fallback depth.
```

Flag format: none (informational section, no verdict).

---

### A2. Nearby Schools

**Server-rendered (2026-12-01; `area-schools.js`). The AI does not write this section.** One table of every open
school within a mile as the crow flies of the postcode (any postcode district), sorted by phase group (primary,
secondary, all-through, sixth form, then special, independent, nursery) and, inside each, by WALKING distance.

```
| School | Phase · ages | Walk | Inspection | Results | Overall |
| **Redriff Primary, City of London Academy** (478 pupils) | Primary · 3–11 | 0.3 mi · 6 min | Outstanding (November 2023) | Strong (reading, writing & maths 89%) | Strong |
| **St Peter's London Docks CofE Primary School** (232 pupils) | Primary · 3–11 | 1.9 mi · 44 min ⚠ | Outstanding (March 2019, out of date) | Strong (reading, writing & maths 83%) | Strong (results only) |
| **Cavendish School** (38 pupils) | Special · 11–16 | 1.1 mi · 24 min | — | — | not scored |
```

- **Walk** comes from a walking-route service (OpenStreetMap, one request for all schools); ⚠ = at least 1.5x the straight
  line and at least 0.3 mi further (a river, railway or tunnel). If the service fails: straight-line distances, marked `*`.
- **Fixed criteria** (printed under the table): Inspection (Ofsted: Outstanding = Strong, Good = Good, Requires
  improvement = Mixed, Inadequate = Weak; area grades or report cards averaged where there is no single grade; a grade more
  than six years old is shown as "out of date" and not banded). Results: primary reading, writing & maths vs the national
  figure (+10 / 0 / -10 points); secondary Attainment 8 vs national (+5 / 0 / -5). Overall: the average of what could be
  scored, saying "(results only)" or "(inspection only)" when it rests on one measure.
- Independent, special and nursery schools are listed, not scored. All-through schools are scored on both key stages.
- If fewer than three secondary or all-through schools are within a mile, a note says so.

---

### A3. Quick Comparison Grid

AI-written. Lightweight table — high-level only, not Prompt 2 depth.

```
| School | Academic | Access realism | Best for | Flag |
|---|---:|---:|---:|---:|
| Redriff Primary | Strong (KS2 above national) | Tight catchment | State primary families | 🟢 |
| St John's Primary | Good | Faith-limited | Catholic families | 🟡 |
| Bacon's College | Mixed (P8 below avg) | Open — mixed catchment | Faith ethos secondary | 🟡 |
| City of London Academy | Strong (P8 well above) | Competitive | Academic-focused families | 🟢 |
| Haberdashers' Aske's | Outstanding (top P8) | Highly selective | Top academic performers | 🟢 |
```

**Table rules:**
- Maximum 6 columns (compact — this is not Prompt 2's full table)
- Flag: 🟢 = strong recommendation, 🟡 = conditional/niche, 🔴 = avoid
- "Access realism" = how likely a typical family is to get a place
- Do NOT include: class size, fees breakdown, destinations detail, full inspection analysis
- If the parent described a child, add a one-line "Child fit" row at the bottom

Flag format: none (informational).

---

### A4. Area Strengths & Weaknesses

AI-written. Narrative assessment of the area ecosystem.

```
**Strengths**
- Strong primary provision with multiple Good/Outstanding options within 1 mile
- Good secondary depth — 3+ solid state secondaries within commute range
- Good transport links into central London (Canada Water, Surrey Quays)
- Improving area — IMD has shifted from decile 7 (2015) to decile 8 (2025)

**Weaknesses**
- Catchment-sensitive: top primaries have tight admission radii (<0.5 mi in some cases)
- Limited private options — families wanting independent schools must look further afield
- Some secondaries show below-average Progress 8 — check individual school performance
- Housing costs are high and rising — 3-bed houses start at ~£600k
```

Flag format: none.

---

## Part B — Area Data (server-rendered)

### B1. Area Profile

Server-rendered table. Shows demographics for the searched postcode/area.

```
|  | Value |
|---|---:|
| Postcode | SE16 7LP |
| Area | Southwark, London |
| MSOA | Southwark 001 |
| LSOA | Southwark 001A |

| Deprivation | Value | England decile |
|---|---:|---:|
| IMD score | 12.4 | 8 (less deprived) |
| IMD rank | 24,310 / 32,844 | — |
| Income deprivation | — | 7 |
| Employment deprivation | — | 8 |
| Education deprivation | — | 9 |
| Health deprivation | — | 6 |
| Crime | — | 5 |
| Housing & services | — | 7 |
| Living environment | — | 9 |

| Household income | Value |
|---|---:|
| Mean gross annual (ONS) | £48,200 |
| Mean gross annual (Crystal Roof) | £52,100 |
| Net annual after housing costs | £31,400 |

| Ethnicity (Census 2021) | % |
|---|---:|
| White | 48% |
| Asian | 22% |
| Black | 16% |
| Mixed | 8% |
| Other | 6% |

| Qualifications (Census 2021) | % |
|---|---:|
| No qualifications | 12% |
| Level 4+ (degree) | 48% |

| Occupation (Census 2021) | % |
|---|---:|
| Managerial / professional | 42% |
| Intermediate | 24% |
| Routine / manual | 20% |
```

IMD decile: 1 = most deprived, 10 = least deprived. Sub-domain deciles shown when
available (2025 preferred, 2019 fallback).

---

### B2. Crime & Safety

Server-rendered (implemented 2026-12-01, `police-uk.js`), from the Police UK street-level API: crimes within about a mile of the postcode centre, newest three months by category with each category's share and a total row, the last six months month by month, then a short comparison with nearby areas.

```
| Category | Crimes | Share |
| Violence and sexual offences | 959 | 26% |
| **All recorded crime** | **3,643** | 100% |

**Compared with nearby areas.** 5 of 8 nearby areas recorded more crime than here and 3 fewer, over the same months. Same method, centred two miles away:
| Area | Crimes | Compared with here |
| Spitalfields & Banglatown, Tower Hamlets (north-west) | 8,202 | +125% |
| **Here (SE16 5LQ)** | **3,643** | — |
| East Greenwich, Greenwich (south-east) | 2,178 | -40% |
```

The comparison counts crimes within a mile of eight points two miles away (N, NE, E ...), for the same months, named by ward and district (postcodes.io). A point with no homes within 1 km (river, sea, fields) is dropped; fewer than three comparable areas means no comparison. It shows the busiest two, here, and the quietest two. These are counts, NOT per-resident rates, so busy town centres always look busier: the page says so. Per-1,000 rates with a local-authority and England comparison are the aim (TD-032); the spec's rate / England average / 5-year trend columns are not built.

---

### B3. Housing

Server-rendered table. Property prices and rental costs.

```
| Property type | Median buy price | Median rent (pcm) |
|---|---:|---:|
| Flat | £385,000 | £1,700 |
| Terraced | £620,000 | £2,400 |
| Semi-detached | £780,000 | £2,900 |
| Detached | £1,150,000 | £3,800 |
| Overall | £550,000 | £2,100 |
```

Source: Land Registry Price Paid (last 5 years, within 800m of postcode centroid)
for buy prices. Rental data from web search (Rightmove/Zoopla) — AI-populated if
not pre-fetched.

**Note:** Rental data and property-type breakdown for buy prices not yet pre-fetched.
Current implementation has only an overall median. See TD-022 (flats vs houses breakdown).
Rental data requires new data source.

---

### B4. Connectivity

Server-rendered table (implemented 2026-12-01, `stations.js`): the nearest stations by walking time, up to eight, within two miles as the crow flies.

```
| Station | Type | Walk |
|---|---|---:|
| **Canada Water** | Rail station | 0.8 mi · 17 min |
| **Rotherhithe** | Rail station | 0.9 mi · 19 min |
| **Heron Quays** | Underground, DLR or metro stop | 1.1 mi · 25 min ⚠ |
```

⚠ = walk at least 1.5x the straight line (river, railway, tunnel). If the router is down: straight-line miles marked `*`.
Always followed by the "Stations only" caveat: no timetables, frequency, lines served, journey times or buses.

**Not built:** bus stops, major roads, airports, journey times to a destination (need the commute feature).

---

## Part C — Verdict (AI)

### C1. Area Scorecard

AI-written. Dimension ratings for the area as a whole.

```
| Dimension | Rating | Note |
|---|---:|---:|
| State primary depth | Strong | Multiple Good/Outstanding within catchment |
| State secondary depth | Good | Solid options but mixed performance |
| Private options | Limited | Few independents within 2 miles |
| Access realism | Mixed | Top primaries are tight-catchment |
| Fallback strength | Good | Decent alternatives if first choice fails |
| Commute practicality | Strong | Good transport links to central London |
| Affordability | Mixed | High prices but better value than Zone 1–2 |
```

Ratings: Strong | Good | Mixed | Limited | Weak. One sentence per dimension.

Flag format: none (informational section).

---

### C2. Tradeoffs & Risks

AI-written. Bullet list of practical cautions.

```
- **Catchment vs budget**: The best primaries have tight catchments — house prices
  within those radii are 15–20% higher than the area average
- **Secondary depth varies**: Strong at the top (Haberdashers') but mid-tier options
  are inconsistent — check individual Progress 8 scores
- **Faith school dependency**: Two of the strongest primaries are faith-based;
  non-religious families have fewer top-tier options
- **Rising demand**: Several schools in the area have seen oversubscription ratios
  increase over the last 3 years — admissions may tighten further
```

**Child fit summary** (only if child described): one short paragraph.

---

### C3. Best Next Moves

AI-written. Bullet list of practical next actions.

```
- **Narrow your radius**: Focus on the SE16 7xx postcode sector for the best
  primary catchment options
- **Visit Redriff Primary and St John's**: Both have open days in September–October
  — check school websites for exact dates
- **Check admissions criteria**: For Haberdashers' Aske's, check the music aptitude
  test requirements and banded admissions policy
- **Compare with SE15**: Peckham/Nunhead offers similar transport links with
  slightly lower house prices — worth a parallel search
- **Monitor catchment trends**: Use the local authority's admissions dashboard
  to check how catchment radii have changed over the last 3 years
```

---

### C4. Sources

AI-written. Links used.

```
Primary Sources
- [Redriff Primary — Ofsted](https://reports.ofsted.gov.uk/provider/21/100865)
- [Haberdashers' Aske's Hatcham College — Ofsted](https://reports.ofsted.gov.uk/...)
- [GIAS — Redriff Primary](https://get-information-schools.service.gov.uk/Establishments/Establishment/Details/100865)
- [DfE Performance — City of London Academy](https://www.compare-school-performance.service.gov.uk/...)
- [ONS Income Estimates — Southwark 001 MSOA](https://www.ons.gov.uk/...)
- [IMD 2025 — Southwark 001A LSOA](https://findthatpostcode.uk/...)

Secondary Sources
- [Rightmove — SE16 property prices](https://www.rightmove.co.uk/...)
- [Police UK — Southwark crime statistics](https://www.police.uk/...)
- [TfL — Canada Water station](https://tfl.gov.uk/...)
```

---

## Wiremock notes

### What's server-rendered (deterministic, no AI)

| Section | Status | Data source |
|---|---|---|
| B1. Area Profile | ✅ Implemented (`getAreaData` + `fmtAreaDataSlim`) | IMD, ONS, Nomis, Crystal Roof |
| B2. Crime & Safety | ✅ Counts by category, 6-month trend | Police UK API (`data.police.uk`) |
| B3. Housing | ⚠️ Partial — overall median only | Land Registry (buy), Rightmove (rent — AI) |
| B4. Connectivity | ⚠️ Stations only | NaPTAN (bundled), OSM walking routes |

### What's AI-written

| Section | Key constraints |
|---|---|
| A1. Direct Answer | One paragraph. Must use a clear verdict word: strong/good/mixed/limited |
| A2. Top Schools | 3–5 schools, numbered. Each: why it matters, best for, main caution |
| A3. Quick Comparison Grid | Max 6 columns. Lightweight — NOT Prompt 2 depth. No class size or fees detail |
| A4. Area Strengths & Weaknesses | Ecosystem-level, not per-school |
| C1. Area Scorecard | 7 dimensions, rating + one-sentence note |
| C2. Tradeoffs & Risks | Bullets. New points only — no restating |
| C3. Best Next Moves | Practical, actionable. Include visit suggestions with dates if findable |
| C4. Sources | Primary (gov data, Ofsted, school sites) + Secondary (all other URLs) |

### What Branch 3 explicitly does NOT do (unlike Branch 2)

- ❌ Per-school deep-dive inspection analysis
- ❌ Full class size research hunt
- ❌ Detailed destination/fees treatment unless parent explicitly asks
- ❌ Side-by-side full-width comparison table (Prompt 2's job)
- ❌ "Winner" logic — Branch 3 doesn't pick a winning school, it assesses the area
- ❌ Observations sections (no interleaving needed)

### Prompt boundaries

```
Prompt 1: "Tell me about this school."        (deep, one school)
Prompt 2: "Compare these schools."            (delta analysis, winner)
Prompt 3: "Is this area good for schools?"    (ecosystem scan, shortlist)
Prompt 4: "What's my backup plan?"            (admissions strategy)
```
