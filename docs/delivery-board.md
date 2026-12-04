# Delivery board (Trello)

Board: https://trello.com/b/n0ZrTuwn/school-scanner-delivery  (id `6b12899fd76a93539b620f80`). This is the delivery backlog: every request the user makes to Claude, and the technical debt. It is SEPARATE from the visitor-feedback board ("School Scanner feedback", the one the page's feedback form feeds): never mix them.

Ids (not secret; they only work with the Trello credential in the environment's network secret for `api.trello.com`):

| Lane (left to right) | id |
|---|---|
| Backlog | `6b1289c0e4e494531553aca8` |
| Waiting on you | `6b1289c030c7a70857f11fb2` |
| In progress | `6b1289a0d76a93539b620fa0` |
| In review | `6b1289c14b06db760a03c9bf` |
| Done | `6b1289a0d76a93539b620fa1` |
| Parked / won't do | `6b1289c1d2c5112fa2caf890` |

| Label | id |
|---|---|
| Request | `6b1289a0d76a93539b620f98` |
| Feature | `6b1289a0d76a93539b620f93` |
| Data | `6b1289a0d76a93539b620f95` |
| Tech debt | `6b1289a0d76a93539b620f97` |
| Bug | `6b1289a0d76a93539b620f96` |
| UX | `6b1289a0d76a93539b620f94` |
| Needs review | `6b1289c3d42470d4ae15b1b9` |
| Branch 1 | `6b1289c422abffd9e77b31ed` |
| Branch 2 | `6b1289c42aa163b3f577a766` |
| Branch 3 | `6b1289c4d7c6815b82c09256` |

How a request is tracked (the user's standing decisions, 2026-12-04):
1. When the user makes a request, Claude creates a card in **Backlog** (the one intake lane), or in **In progress** if work starts at once. Label **Request** (plus Bug / Feature / UX / Data and Branch 1-3 where they fit). The description quotes the user's words and the date.
2. **The order of Backlog is the priority: the higher a card, the closer to delivery.** New cards are placed where they belong in that order, not just at the bottom. The user reorders by dragging; Claude respects the order when picking the next piece of work.
3. **Waiting on you** holds only cards that need a decision or a setting change from the owner.
4. A card moves to **In review** when a PR is open, and to **Done** when the change is deployed and checked on the live site. PR and commit links go in the description.
5. Anything postponed or dropped goes to **Parked / won't do** with the reason.
6. Technical debt is a card with the **Tech debt** label. `TECH_DEBT.md` is history and gets no new items. The older items (TD-001 to TD-028) carry **Needs review** until someone checks them against the code.
7. **A request that comes from a visitor's feedback ticket is linked both ways** (user's standing decision, 2026-12-04: "when you log a ticket on delivery board - link it to the feedback board ticket"). The delivery card gets the feedback card's address as an attachment (and the feedback text quoted in its description); the feedback card gets the delivery card's address back. Feedback board: https://trello.com/b/PKnXZuyN/school-scanner-feedback. A feedback ticket that is only a test needs no delivery card; say so on the card.
