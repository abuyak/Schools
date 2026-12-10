# School Scanner — privacy notice (DRAFT for the owner's approval)

> **Status: PUBLISHED 2026-12-08 at /privacy.html (owner: "Enable ip logging and publish privacy policy in its current state. We will do mail forwarding later"). The page is generated from this file: edit the notice here (the part before "## For the owner") and run `node scripts/build-privacy-page.mjs`; a test fails if the page and this file differ. Earlier status: draft, not published, not linked from the site. The owner said on 2026-12-04 "i'm not ready for privacy notice": parked until they are. The operator's name and address are now filled in (owner, 2026-12-07: Diligent QA Limited, company number 11303851, from Companies House). The contact address is hello@schoolscanner.co.uk (owner, 2026-12-07; the mailbox must exist before the notice is published). Log retention is decided: indefinite (owner, 2026-12-07).** Written from what the code does on 2026-12-04, in plain language. It is not legal advice: have it read by someone who can give it (the Information Commissioner's Office, ico.org.uk, has a free privacy-notice checklist for small organisations). The last section lists what I could not check.

---

## The short version

- You do not need an account, and we do not use cookies or store anything on your device.
- We keep what you ask and a short record of how the site is used, so we can fix problems and improve it.
- If you send feedback, we keep what you write, and your email address only if you give one.
- IP addresses are now kept in the logs, next to your question or feedback, to keep the service secure and to see roughly where in the country it is used. We do not know who you are or what device you use, and we do not sell or share your information for advertising.
- Your question is sent to an AI service (OpenAI) and to public data services so we can build your answer.

## Who we are

School Scanner is run by **Diligent QA Limited**, a private limited company registered in England and Wales (company number 11303851). Our registered office, and the address for letters, is Apollo House, Hallam Way, Whitehills Business Park, Blackpool, FY4 5FS. We decide how the information described here is used, so under UK data-protection law we are the "controller". You can contact us at hello@schoolscanner.co.uk, or through the feedback form at the bottom of any page.

## What we collect, and why

| What | When | Why |
|---|---|---|
| **Your question**: the school names, postcode or area, and anything you type in "What matters to you?" | When you press "Get my answer". The first 200 characters are kept in our logs. | To build your answer, and to see which questions fail so we can fix them. |
| **Which question type you chose and how the site was used**: for example "Check an area" chosen, question sent, answer shown, how long it took, which section you rated | As you use the page | To see what works and what does not. These records hold no name, email or device details. |
| **Where you came from**: the campaign tags on the link you followed (for example `utm_source=facebook`, and for a search advert the keyword it matched) and the name of the website that linked to us (for example facebook.com), never the page you were on | When you open the page, and with each question | To see which of our links and adverts bring visitors, so we spend on what works. It is not stored in your browser. |
| **Section ratings** (👍 / 👎): which section and which way you voted | When you press a thumb | To find the sections that help and the ones that need work. |
| **Feedback you write**: your text, the section and rating if any, the date, the version of the site, and your email address **only if you choose to give one** | When you send feedback | To read and act on it, and to reply if you asked us to. It is copied to a private Trello board our team uses to track fixes. |
| **A daily count to limit use**: a scrambled (hashed) form of your internet address combined with the date, and how many answers it has asked for that day | When you ask a question | So no one can run up the cost of the service. We cannot turn the scrambled value back into your address, it is different every day, and it is deleted after about three days. |
| **Your internet (IP) address** | When you ask a question or send feedback: IP addresses are now kept in the logs, in the record for that request | To keep the service secure and prevent abuse, and to see roughly where in the country the service is used. We do not use it to identify you. |

## What we do not collect

- We do not use cookies, and we do not store anything in your browser.
- We do not record your precise location, and we do not collect your name or any account details. Your internet address is kept in the logs only, as described above.
- We do not ask for your name, your child's name, your address or any account details, and we ask you not to put them in your question or feedback. If you do, they will be in our records until we delete them.
- We do not put advertising or third-party tracking services on this site.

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

- Usage and question records, and the IP addresses kept with them in the logs: **kept indefinitely.** There is no automatic end date.
- Feedback cards: kept indefinitely, for tracking and audit purposes.
- The daily answer count (how many answers one visitor has asked for today, used to limit use): about 3 days, then deleted automatically.
- IP addresses are kept in the logs, so they are kept for as long as the logs are: indefinitely.

## Your rights

Under UK data-protection law you can ask us what we hold about you, ask us to correct or delete it, and object to how we use it. Because we do not know who you are, we can only find your information if you give us something to search for, such as the email address you used in feedback. Contact hello@schoolscanner.co.uk, or use the feedback form at the bottom of any page. If you are not happy with how we handle your information you can complain to the Information Commissioner's Office: ico.org.uk, 0303 123 1113.

## Our legal basis

We use this information because it is in our legitimate interest to run, secure and improve the service, and because you ask for an answer. Where you give us an email address, you do so by choice and can ask us to delete it at any time.

## Changes

If we change this notice we will update the date below. Last updated: 10 December 2026.

---

## For the owner: what I could not check, and what the code says that the notice should reflect

1. **The page sentence about location: fixed 2026-12-07.** It said "Your question and approximate location are logged anonymously ... No personal information is collected". The code does not log location, and a question can contain personal details. It now reads: "Your question is saved, without your name or contact details, to help us improve the service. Please do not put personal details in it." The only location in the code is a fixed "London" hint sent to OpenAI's web search, the same for every visitor.
2. **Logs have no end date.** The AWS log group for the Lambda has no retention set in `template.yaml`, so question text (first 200 characters) is kept indefinitely. A retention period (for example 90 days) should be set; it is a deploy-settings change, so I would ask first.
3. **AWS access logs.** I found no CloudFront or S3 access logging configured in the template, so no addresses are kept there by us. I cannot see account settings outside the repository: please confirm no access logging was switched on in the AWS console.
4. **OpenAI.** I do not know your OpenAI organisation's data settings (retention, whether data may be used for training). Please check and, if needed, adjust the "OpenAI" row.
5. **Trello.** Feedback cards (and any email) sit in your Trello workspace; Trello's own retention and the people with access are yours to confirm.
6. **Children's data.** The site is for parents. If anyone under 13 could use it, the law asks for extra care; I have assumed not.
7. **Who is the controller.** Filled in on 2026-12-07 from the owner's instruction and the Companies House record (https://find-and-update.company-information.service.gov.uk/company/11303851): **Diligent QA Limited**, private limited company, company number 11303851, status Active at the time of reading, registered office Apollo House, Hallam Way, Whitehills Business Park, Blackpool, England, FY4 5FS. Please confirm (a) this is the company that runs School Scanner and the name it should trade under, (b) that "registered in England and Wales" is right (the record shows an English registered office), and (c) the **contact email** (still blank: it should be an address on the domain, not a personal inbox, once one exists). **Data-protection fee:** organisations that handle personal data, even a little, usually have to register with the ICO and pay a yearly fee (the smallest tier is a few tens of pounds) unless an exemption applies; I cannot tell from here whether the company already pays it, so please check at ico.org.uk/fee-checker.
8. **Third-party services.** The list matches today's code. If a service is added (for example analytics tools, payments for the paywall), this notice must change first.
9. **Accounts, when the paywall arrives (owner, 2026-12-07: "We may need users to have an account later").** Today the notice says, correctly, that there is no account. Before any account or payment goes live, this notice must change, in the same release: (a) the short version's first line ("You do not need an account") and "What we do not collect" (it says we do not ask for account details); (b) a new row in the collection table: email address, a sign-in secret (stored only as a one-way hash, or handled entirely by a sign-in provider, whichever is built), the date the account was made, what was bought and when, and which answers an account has unlocked; (c) a new row in "Who else sees your information" for the payment provider (it takes the card details: we should never see or store them) and for any sign-in or email-sending service; (d) a retention line for accounts (kept while the account is open, then deleted on request; purchase records may have to be kept for tax, commonly six years); (e) the rights section: how to delete an account and get a copy of its data; (f) the legal basis for purchases (a contract with the customer) and for tax records (a legal duty); (g) the analytics card's "internal traffic" tag and visitor counts, if built, described honestly (no cookie is needed for them; if a cookie is ever added, a consent banner is needed first). Also: the site must keep working without an account for the free part, and the privacy notice must be linked from the page before any sign-up form exists.
10. **Visitor addresses (owner, 2026-12-07).** The notice now says plainly that visitors' internet (IP) addresses are kept in the logs, indefinitely, and that records and feedback cards are kept indefinitely (the owner asked for "for now" and internal wording to be removed: nobody needs to know them). **The notice and the behaviour must go live together:** do not publish the notice until address logging is switched on (the switch is in `PROJECT_LOG.md`, entry "platform.log_ip", 2026-12-07), and do not switch it on before the notice is published and linked from the page. Before that day: check the ICO fee, fill in the contact email and the date. The reasons the notice gives are keeping the service secure and preventing abuse, and seeing roughly where in the country the service is used. If a coarse place lookup (country, region or town, address dropped) is built later, the address lines change to the rough area. If a hosted analytics service is chosen instead (for example a cookieless one), it needs its own row in "Who else sees your information".
