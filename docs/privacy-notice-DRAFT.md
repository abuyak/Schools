# School Scanner — privacy notice (DRAFT for the owner's approval)

> **Status: draft. Not published, not linked from the site. The owner said on 2026-12-04 "i'm not ready for privacy notice": parked until they are. Still blank: the operator's name, the contact email and the log retention period.** Written from what the code does on 2026-12-04, in plain language. It is not legal advice: have it read by someone who can give it (the Information Commissioner's Office, ico.org.uk, has a free privacy-notice checklist for small organisations). Items in [square brackets] need the owner's input. The last section lists what I could not check.

---

## The short version

- You do not need an account, and we do not use cookies or store anything on your device.
- We keep what you ask and a short record of how the site is used, so we can fix problems and improve it.
- If you send feedback, we keep what you write, and your email address only if you give one.
- We do not know who you are, where you are, or what device you use, and we do not sell or share your information for advertising.
- Your question is sent to an AI service (OpenAI) and to public data services so we can build your answer.

## Who we are

School Scanner is run by [owner's name or organisation, and a postal address or "registered in …"]. We decide how the information described here is used, so under UK data-protection law we are the "controller". You can contact us at [contact email].

## What we collect, and why

| What | When | Why |
|---|---|---|
| **Your question**: the school names, postcode or area, and anything you type in "What matters to you?" | When you press "Get my answer". The first 200 characters are kept in our logs. | To build your answer, and to see which questions fail so we can fix them. |
| **Which question type you chose and how the site was used**: for example "Check an area" chosen, question sent, answer shown, how long it took, which section you rated | As you use the page | To see what works and what does not. These records hold no name, email or device details. |
| **Section ratings** (👍 / 👎): which section and which way you voted | When you press a thumb | To find the sections that help and the ones that need work. |
| **Feedback you write**: your text, the section and rating if any, the date, the version of the site, and your email address **only if you choose to give one** | When you send feedback | To read and act on it, and to reply if you asked us to. It is copied to a private Trello board our team uses to track fixes. |
| **A daily count to limit use**: a scrambled (hashed) form of your internet address combined with the date, and how many answers it has asked for that day | When you ask a question | So no one can run up the cost of the service. We cannot turn the scrambled value back into your address, it is different every day, and it is deleted after about three days. |

## What we do not collect

- We do not use cookies, and we do not store anything in your browser.
- We do not record your location. (The site's current wording about "approximate location" is being corrected: [owner to confirm].)
- We do not ask for your name, your child's name, your address or any account details, and we ask you not to put them in your question or feedback. If you do, they will be in our records until we delete them.
- We do not use advertising or tracking services.

## Who else sees your information

We use these services to build your answer. Each receives only what it needs:

| Service | What it receives | Why |
|---|---|---|
| **OpenAI** (the AI that writes parts of your answer, and searches the web) | Your question and the public school data we gathered | To write the summary, research and area assessment |
| **Government and public data services**: Get Information About Schools, Ofsted, the Department for Education, Police UK, the Land Registry, the Census (Nomis), postcodes.io | School names, URNs, postcodes and map points taken from your question | To fetch the official figures |
| **OpenStreetMap** (place search and walking routes) | A place name or map point | To find an area and work out walking times |
| **Amazon Web Services** (hosting, in the UK/EU region eu-west-2 for the answer service; the website pages are delivered by its worldwide network) | Everything above, as the hosting provider | To run the site |
| **Trello** (Atlassian) | The feedback you send, with your email if you gave one | To track feedback on a private board |

We do not sell your information. We do not share it with anyone else except where the law requires it.

## How long we keep it

- Usage and question records: [owner to decide: for example 90 days]. *(Today they are kept without an end date: see the checks below.)*
- Feedback cards: until the issue is resolved, then 12 months (owner's choice, 2026-12-04).
- The scrambled daily count: about 3 days, then deleted automatically.

## Your rights

Under UK data-protection law you can ask us what we hold about you, ask us to correct or delete it, and object to how we use it. Because we do not know who you are, we can only find your information if you give us something to search for, such as the email address you used in feedback. Contact [contact email]. If you are not happy with how we handle your information you can complain to the Information Commissioner's Office: ico.org.uk, 0303 123 1113.

## Our legal basis

We use this information because it is in our legitimate interest to run, secure and improve the service, and because you ask for an answer. Where you give us an email address, you do so by choice and can ask us to delete it at any time.

## Changes

If we change this notice we will update the date below. Last updated: [date].

---

## For the owner: what I could not check, and what the code says that the notice should reflect

1. **The page sentence about location: fixed 2026-12-07.** It said "Your question and approximate location are logged anonymously ... No personal information is collected". The code does not log location, and a question can contain personal details. It now reads: "Your question is saved, without your name or contact details, to help us improve the service. Please do not put personal details in it." The only location in the code is a fixed "London" hint sent to OpenAI's web search, the same for every visitor.
2. **Logs have no end date.** The AWS log group for the Lambda has no retention set in `template.yaml`, so question text (first 200 characters) is kept indefinitely. A retention period (for example 90 days) should be set; it is a deploy-settings change, so I would ask first.
3. **AWS access logs.** I found no CloudFront or S3 access logging configured in the template, so no addresses are kept there by us. I cannot see account settings outside the repository: please confirm no access logging was switched on in the AWS console.
4. **OpenAI.** I do not know your OpenAI organisation's data settings (retention, whether data may be used for training). Please check and, if needed, adjust the "OpenAI" row.
5. **Trello.** Feedback cards (and any email) sit in your Trello workspace; Trello's own retention and the people with access are yours to confirm.
6. **Children's data.** The site is for parents. If anyone under 13 could use it, the law asks for extra care; I have assumed not.
7. **Who is the controller.** I have left your name or organisation, address and contact email blank.
8. **Third-party services.** The list matches today's code. If a service is added (for example analytics tools, payments for the paywall), this notice must change first.
