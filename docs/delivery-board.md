# Delivery board (Trello)

Board: https://trello.com/b/n0ZrTuwn/school-scanner-delivery  (id `6b12899fd76a93539b620f80`). This is the delivery backlog: every request the user makes to Claude, and the technical debt. It is SEPARATE from the visitor-feedback board ("School Scanner feedback", the one the page's feedback form feeds): never mix them.

Ids (not secret; they only work with the Trello credential in the environment's network secret for `api.trello.com`):

| List | id |
|---|---|
| Inbox | `6b1289a0d76a93539b620f9f` |
| In progress | `6b1289a0d76a93539b620fa0` |
| Done | `6b1289a0d76a93539b620fa1` |
| Backlog | `6b1289c0e4e494531553aca8` |
| Ready | `6b1289c030c7a70857f11fb2` |
| In review | `6b1289c14b06db760a03c9bf` |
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

How a request is tracked (the user's standing decision, 2026-12-04):
1. When the user makes a request, Claude creates a card in **Inbox** (or **In progress** if it starts at once), label **Request** (plus Bug / Feature / UX / Data and Branch 1-3 where they fit). The description quotes the user's words and the date.
2. The card moves to **In review** when a PR is open, and to **Done** when the change is deployed and checked on the live site. PR and commit links go in the description.
3. Anything postponed or dropped goes to **Parked / won't do** with the reason.
4. Technical debt is a card with the **Tech debt** label. `TECH_DEBT.md` is history and gets no new items.
