# Plan — Whitewater meeting follow-ups (2026-12-04)

Every item from the meeting notes, checked against the code and the hosted
database on 2026-12-04. Each one says what exists today, what to build, and
whether it is portal code, GHL setup, or a decision.

Size: **S** ≈ under half a day, **M** ≈ a day or two, **L** ≈ several days.

---

## A. Opportunity cards

### A1. One Actions menu with plain instructions — M, code

**Today:** the card footer is a row of icon buttons. On the left are Inquiry,
Conversations, Notes and Tasks. On the right are Pause follow-ups and Move to
(`pipeline-board.tsx` ~L766–817). The icons don't say what they do.

**Build:** keep Conversations as its own labelled button, since it's used
most. Replace the rest with one **Actions** button. It opens a menu where each
row has a label and a line that says what it does:

- *View inquiry*: "The form the client filled in"
- *Notes* / *Tasks*: "Saved on the contact in GHL"
- *Pause follow-ups*: "Stops GHL's automatic chase emails and texts for this
  contact until you resume"
- *Move to stage…*: "Moves the deal on the pipeline. Lost asks for a reason"
- *Change coordinator…* (managers): see A2
- *Open event steps*: when a portal event exists

The existing components (`FollowUpPauseButton`, `OpportunityStageMenu`,
`OpportunityCoordinatorMenu`, the drawers) become what the menu items open,
so their behavior doesn't change.

### A2. Make "click the name to switch coordinator" visible — S, code

**Today:** for managers, the coloured name tab is the button
(`OpportunityCoordinatorMenu`), but nothing hints at that.

**Build:** add a small chevron or pencil to the tab, with a tooltip that says
"Change coordinator", and put the same action in the A1 menu. Coordinators
keep a plain label. Only managers assign (`canAssignCoordinators`).

### A3. Event checklist with jump buttons — already built

The **Coordinator Steps** tab (`bdc934a`, live since 2026-12-01) is the
checklist they saw. It has 17 steps, most tick themselves, and the rest have
Mark done / N/A. Every step has a button that jumps to the right place
(Contracts, Launch portal, Room bookings, Conversations…). **No work, unless
the team's feedback asks for changes.**

---

## B. Manager and coordinator dashboards

### B1. One list of every event, with stage, due dates and flags — L, code

This is the biggest piece and the one they asked for most.

**What makes it possible:** every inquiry already creates a draft portal
event through the Step 1 webhook (29 events in the database today: 16 draft
form, 1 draft phone, 12 launched). So the list can include unbooked inquiries
without calling GHL once per card.

**Build:** a table on the Dashboard (or a new "Overview" page) with one row
per open event:
event · coordinator · deal stage · event date · next step + due date ·
overdue badge · contract status.
Filters and flags along the top: **Unassigned**, **Contract awaiting
approval**, **Overdue step**, **Next 14 days**.

**The technical work:** today the Steps tab works out next step and overdue
one event at a time (`loadCoordinatorSteps`), and it reads the deal stage with
one GHL call per event. That can't run 250 times on one page (see the volume
notes in `roadmap.md`). The fix is a batch loader:

- one Opportunities search for every stage, which the Opportunities page
  already does;
- one query per table for reservations, contracts, checklist sections, step
  marks and integration logs;
- `buildCoordinatorSteps` run on each event in memory. It's already pure and
  tested, so it doesn't change.

### B2. Coordinator's own dashboard — S, comes with B1

The same list, limited to "me" with the existing `resolveViewScope`
(coordinators can already switch to All or to another coordinator). It
replaces the coordinators' own spreadsheets and PandaDoc lookups.

### B3. Unbooked inquiries missing from the calendars — covered by B1

Both calendars read `reservations`, so an event appears only once it has room
blocks (Step 3). B1 is where unbooked inquiries show up. **Optional extra (S):**
a "Not yet booked" strip on the Events Calendar that marks each inquiry's
date of interest with no room. Decide after B1 is in use.

---

## C. Email formatting and sender addresses

### C1. Snippets lose their formatting — M, code

**Built 2026-12-08 (not committed yet).** Email replies use a small
formatting editor (no TipTap: contentEditable with five buttons was enough).
Snippets go in with their formatting; pasted text and snippets are cleaned to
structure only. All 12 live email snippets checked. One live test send to
Austin's own contact went out 2026-12-08: formatting confirmed in the inbox (it landed in spam; see C2).

**Cause (ours):** the drawer's reply box is plain text. A snippet's HTML goes
through `htmlToText`, then `textToEmailHtml` rebuilds bare paragraphs and
lists, so bold, links and spacing are lost.

**Build:** a rich-text reply box (a small editor such as TipTap, limited to
bold, italic, links, lists and paragraphs). Snippets insert as HTML, run
through the existing sanitizer (the audit rule: no fonts or colours, keep
structure), and send as HTML. Texts (SMS) stay plain.

Form-submission emails (25+ branches) are GHL workflow emails. Whitewater
reports wording problems, and we don't edit those.

### C2. "Group Sales on behalf of", no signature — mostly GHL setup, plus one test

Two different senders are involved:

1. **Drawer emails (portal):** `ae6d9eb` now sends from the person signed in,
   but **it hasn't been tested with a live send yet**. Do one test to Austin's
   own contacts (with his OK) and check the From line, the signature and
   whether "on behalf of" appears.
2. **GHL workflow emails:** these send from the Group Sales address. "On
   behalf of" usually means the From domain (whitewater.org) isn't the domain
   GHL actually sends through. To fix it in GHL:
   - set up a **dedicated sending domain** for the location (Settings → Email
     Services) on a whitewater.org subdomain;
   - in workflows that write to a client who already has a coordinator, set
     From name and email to the **assigned user**, so the email carries their
     signature.

**Deliverable from us (S):** a one-page list of every place email leaves the
system. That covers portal Mailgun (`no-reply@mg.whitewater.org`), drawer
sends, and each GHL workflow email step. Each entry gives its current From
and the From it should have. Cathy/Austin make the GHL changes.

---

## D. PandaDoc and GHL issues

### D1. "Failed" when creating a contract for non-Bellaworks emails — needs the production key

**Known cause, not a bug:** the key the portal uses is PandaDoc's **sandbox
key**. Sandbox only sends to workspace members, so any client email gets a
403, "not allowed to send documents outside of your organization." Austin's
email works because he's a workspace member. The only fix is a **production
API key**, which PandaDoc issues only with sales approval on an
Enterprise/API plan. It has been open since 2026-09-17.

**Build (S):** while we wait, replace the bare "failed" with plain words: "Our
PandaDoc connection is still in test mode and can only send to Whitewater
staff addresses."
**Ask Whitewater:** who's getting the production key from PandaDoc, and when.

### D2. Coordinators set the payment schedule in GHL — research first, then a decision

**Today:** the 50% deposit is set in PandaDoc at review, and the client pays
inside PandaDoc right after signing. The portal **books the rooms on the first
payment** (`document.paid`) or on Paying by check.

Moving payments to GHL changes that rule. Before building:

- confirm GHL Payments is connected to a processor for this location;
- confirm GHL invoices can carry a deposit/balance schedule that a
  coordinator sets per event, and that we get a webhook when it's paid;
- decide what books the rooms (GHL deposit paid?) and turn the payment step
  off in the PandaDoc templates.

**Research spike (S)**, then a decision. The build after that is probably M–L.

**Update 2026-12-16 — payment plans inside PandaDoc.** PandaDoc can split a
contract into installments, but only in its own editor: its API can't set
or read a payment schedule, and it keeps the document at "Waiting for
payment" until the **last** installment, with no notice per installment.

- **Built (bb7a5f5):** a **First payment received** button on signed,
  unpaid contracts. It books the rooms like Paying by check. A one-payment
  contract still books by itself when PandaDoc shows it paid.
- **Ways to let coordinators choose the schedule** (their call):
  - **A. Templates per plan.** A Payment plan dropdown on the contract form
    picks a PandaDoc template set up with that schedule. Quick for
    coordinators; every template copied once per plan, plans fixed.
  - **B. Set payments in PandaDoc before sending** (recommended). A checkbox
    holds the contract as a draft with **Set payments in PandaDoc** and
    **Send to client** buttons. Any split, no template copies.
- **Ways to make the first installment automatic** (not checked yet):
  1. **Stripe.** PandaDoc takes card payments through Whitewater's Stripe
     account, so each installment probably appears there as its own
     payment. A Stripe webhook could book the rooms on the first one.
     Needs access to their Stripe account.
  2. **PandaDoc's document history.** It may record each installment; if
     the API exposes it, the portal could check it on each sync. Less
     reliable than Stripe.

### D3. Every inquiry should appear under Companies — M, code ✅ built 2026-12-08, migration applied

**Today:** the portal's Companies page reads **only the Salesforce archive**
(`sf_company_directory`), so no GHL-era inquiry appears there. This is already
on the cutover list in `roadmap.md` ("GHL-era bookings on company timelines").

**Build:** add portal events and GHL opportunities to the directory, matched
by normalized company name (the inquiry's `companyName`). Show a source label
on each booking (Salesforce / Portal) and include every stage, not just won.
**Decided (Austin, 2026-12-04):** it's the **portal's Companies page**. Every
company that sends an inquiry is listed there, whatever its stage, next to
the Salesforce import. Each company carries a source label: **Salesforce** for
the imported ones, **GoHighLevel** for any that came in through the new
system.

**Built 2026-12-08:** inquiries are grouped by a normalized company name, so
several people from one company land under one company (Stephen's Bank of
America note), and an inquiry from a company already in the archive is
added to that Salesforce company. Migration
`20261208100000_company_directory_ghl` applied 2026-12-08; the live site
shows it once the code is pushed. 21 of the 29 inquiry events have a company stored.

### D4. Reply notifications link back to the event — S, code + one GHL edit ✅ code built 2026-12-08

**Today:** the Customer Replied webhook works now (7 rows in
`ghl_contact_replies`). GHL's own notification to the coordinator links to
the GHL conversation, which tempts them to reply from email.

**Build:** write an **Event link** (`https://groupsales.whitewater.org/admin/events/<id>/steps`)
to a custom field when the event is created. Put it on the **contact**, not
just the opportunity, because Customer Replied is a contact trigger and
opportunity fields may not fill in there. Then Cathy adds
`{{contact.event_link}}` to the notification email with "Reply from the
portal, not this email." Log the new field in `ghl-custom-fields.md`.

**Built 2026-12-08:** the inquiry webhook writes the link to the contact's
`contact.event_link` field (found by key), and deleting an event clears it.
The portal's own staff emails already linked to the event. The **Event Link**
contact field was created in GHL 2026-12-08. The backfill wrote
links to the 18 contacts that already had events (2026-12-08). Still to
do: add `{{contact.event_link}}` to GHL's notification emails.

### D5. Fixing a mistyped inquiry email — S–M, code

**Answer to their open question: yes, it's possible.** The portal keys
everything on GHL ids (opportunity and contact id), not on the email, so
changing the email doesn't break the link.

**Build:** an **Edit contact** action (name, email, phone) on the event page
and in the A1 menu. It calls `PUT /contacts/{id}` and refreshes the event's
snapshot. One case needs care: GHL rejects an email that another contact
already uses. The portal should say so and name that contact, not fail
silently.

---

## E. Salesforce events booked for 2027

**Data check (2026-12-04, staging last pulled 2026-08-31):** 21 won Salesforce
opportunities with future dates (Dec 1, Jan 1, Mar 3, **Apr 11**, May 4,
Jul 1), plus 16 still at Sent Proposal. The staging copy is three months old,
so the real number is higher.

### E0. Refresh the Salesforce pull — S ✅ ran 2026-12-04

Run `scripts/sf-pull.ts` (incremental) for opportunities, accounts, contacts
and documents. It reads from Salesforce and writes only to our staging tables.

### E1. Step 1: show booked Salesforce events in the portal — M, code ✅ built 2026-12-04

**Built:** a Pull and import button on Admin → SF Migration. A dry run on
fresh data found 88 booked events (Dec 2026 – Sep 2027). Only 2 of the 7
Salesforce owners have a GoHighLevel login (Sarah Pence, Danielle Maddox),
so 63 events would come in unassigned. Not imported yet: it needs the
migration applied and the new code live.

- An import (admin button or script) creates one portal event per **won**
  Salesforce opportunity with a future date. It sets `inquiry_source =
  'salesforce'` (the check constraint needs a migration) and a link to the
  Salesforce opportunity. Re-running it updates the same events, keyed on
  `sf_id`, and never duplicates them.
- **No GHL records are created at this step.** That's deliberate: creating
  contacts or opportunities in GHL can set off Step 1 workflows and email
  clients.
- They show in the Events list, the B1 overview and the company page with a
  **From Salesforce** badge. The Steps tab shows them **open, not complete**.
  This handles the warning in the notes: headcounts, balances and catering
  still need follow-up. Their PandaDoc documents (already staged) link from
  the event.
- Calendar: these events have no room blocks. Either coordinators add rooms
  by hand (the team said they have time now), or the strip from B3 shows
  them. See question 2.
  ✅ Built 2026-12-09: they show on the Events Calendar by date (and
  Salesforce rental time when set) until rooms are booked; the Contracts
  tab is hidden on them until they're moved into GHL.
  ✅ Built 2026-12-09: the portal's rooms now match Salesforce's facility
  list (plus Jack's Garage), and the import books each new event's
  facilities for its Salesforce rental time (23 of 81 have both).

### E2. Step 2: move a selected event fully into the system — M, code

Add a **Move into GHL** button on an imported event:

1. find or create the GHL contact (by email, from the Salesforce contact);
2. create the opportunity **directly in Booked**, with tags that keep the
   inquiry workflows from firing (confirm with Cathy which triggers to
   avoid);
3. link the existing portal event and write back the Event Planning App ID.

From there it's a normal event: drawer, steps and launch portal.

---

## Suggested order

| # | Items | Why this order |
| --- | --- | --- |
| 1 | A1, A2, D1 message, D5 | Quick fixes coordinators will notice this week. Little risk. |
| 2 | E0, E1 | Time-sensitive: spring 2027 is the heavy season, and the team has time for manual follow-up **now**. |
| 3 | B1 + B2 (+ D4) | The biggest win for Danielle and Sarah, and it also shows the imported events. |
| 4 | C1, C2 test + sender list | Email quality. C2 is mostly GHL setup on their side. |
| 5 | D3, E2 | Companies view and moving individual events into GHL. |
| — | D2 research, D1 key, GHL sending domain | Waiting on Whitewater or a decision. Run them alongside the rest. |

## Questions for Whitewater — meeting 2026-12-17

1. **The 50% deposit today:** is it set in PandaDoc as a one-time payment of
   50% (balance on a separate Final Payment document), or as an
   installment plan? With an installment plan the rooms only book on the
   First payment received button.
2. **Payment plans (D2):** do coordinators need to choose the schedule per
   contract? If so, option A (a template per plan) or B (set it in
   PandaDoc before sending)?
3. **Automatic first installment:** worth connecting the portal to
   Whitewater's Stripe account, or is the button fine? Who can give Stripe
   access?
4. **GHL Workflows API:** can it be turned on for our integration, so the
   event link can be added to GHL notification emails (and future workflow
   edits) without someone doing it by hand?
5. **Event link in GHL emails (D4):** it's in the Step 3 internal
   notification. Which other coordinator notifications need it?
6. **Do Not Disturb:** when a client asks (in a note or a reply) to stop
   emails or texts, someone must turn on Do Not Disturb for that channel on
   the GHL contact; the portal then blocks it and shows the badge. Who owns
   that?

## Questions for Austin

1. ~~**Companies (D3):** portal or GHL?~~ Answered: the portal's page, with
   Salesforce / GoHighLevel labels.
2. ~~**Salesforce events on the calendar (E1):** should imported events wait
   for coordinators to add room blocks, or show date-only on the Events
   Calendar?~~ Answered: date-only on the Events Calendar (built
   2026-12-09); the Room Calendar keeps real bookings only.
3. **Overview (B1):** a new section on the Dashboard, or its own page in the
   nav?
4. **Payments (D2):** OK to run the GHL Payments research spike before
   anyone promises it to the team?
