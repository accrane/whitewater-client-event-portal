# Portal Manual

_Last updated: 2026-12-30._

This is the working guide for the Whitewater event portal: what each screen
is for, how an event moves from inquiry to event day, and what happens
automatically along the way in GoHighLevel (GHL) and PandaDoc. It is written
for the people who use the portal every day — event coordinators and
managers. Open it any time from the **?** button beside the theme switch.

---

## 1. Who does what

Three systems, three jobs:

| System | Job |
| --- | --- |
| **GoHighLevel** | The CRM. Contacts, opportunities, the Event Sales pipeline, and every email or text that goes to a client. |
| **This portal** | Where coordinators run the event: room calendar, checklists, schedules, contracts, uploads, and the client's own portal page. |
| **PandaDoc** | Holds the proposals and contracts you build in the portal, and handles manager approval, signing and payment. |

GHL is the system of record. The portal mirrors opportunity details and
writes coordinator actions back; when the two disagree, GHL wins on the next
sync. The portal moves opportunities through the pipeline as coordinators work —
linking a room, launching a portal, getting a contract signed — so the
pipeline in GHL reflects what actually happened.

| Person | Where they work | Access |
| --- | --- | --- |
| **Manager** | The portal — everything, including the Admin section, user management, reports, and dollar values | Portal login, Manager role |
| **Coordinator** | The portal — daily event work on any coordinator's events (their own shown by default); no Admin section, no Settings, no Companies directory, no dollar values, and they can't approve contracts or assign coordinators | Portal login, Coordinator role |
| **Client** | Their event portal page | A private link the coordinator sends; no login |
| **Sales** | GoHighLevel | GHL login |

Roles are set by a manager under Admin → Users. A login needs a role to get
in: without one, the sign-in page says the account doesn't have access yet,
and Admin → Users lists it as **No access** until a manager picks Manager or
Coordinator.

### Adding a new coordinator

A coordinator needs two things: a GHL staff user (that is what fills the
**Event Coordinator** dropdown) and a portal login.

1. **In GHL:** go to **Settings → Staff** and create the user. On the first
   dropdown set the role to **User** (not Admin — only staff with the User
   role show up in the coordinator dropdown). Then under **Permissions**,
   click **Copy**, find **Sarah**, and choose her so the new person gets
   the same permissions. Fill in their **Email Signature** in the same
   user settings too: emails sent from the portal to their clients end
   with it.
2. **In the portal:** a manager creates their login under **Admin → Users**
   using the same email address as their GHL user, with the Coordinator
   role. That email match is what lets the portal treat their
   messages, notes, and tasks as theirs in GHL, and what makes the
   dashboard's **My events** filter work.

Once the GHL user is set to User, the person appears in the coordinator
dropdown when reserving rooms or creating an event, and picking them there
emails them about the assignment.

---

## 2. How an event moves through the system

Each step says what a person does and what the systems do on their own in
response.

### Step 1 — Inquiry arrives

**You do:** nothing. The client fills out the inquiry form on the website.

**Automatically:**
- GHL creates the contact and an opportunity in the **New Inquiry** stage of
  the Event Sales pipeline.
- GHL tells the portal about the new opportunity, and the portal creates a
  **draft event** for it, filled in with the contact, group name, inquiry
  type, and date of interest. It appears under **Events** with a Draft
  badge and in the Linked Event list when reserving rooms.
- GHL's own follow-up ("chase") workflows start for that contact.

If an inquiry shows up in GHL but never appears as a draft event, use the
backfill list on the **New inquiry** page (see Step 1b).

### Step 1b — Phone inquiry, and the expedited fast track

**You do:** take an inquiry by phone (or any way other than the website
form) on **New inquiry**, linked from the Opportunities and Events page
headers. The form asks the same questions as the website form — caller,
company, group or event name, inquiry type, location, date of interest,
guests, activity interest, notes, and the yes/no questions — plus the event
coordinator and an **Expedited** box. Expedited starts ticked when the date
of interest is within 14 days and can be flipped either way; it needs an
email address (the portal link goes out by email) and, when a manager takes
the call, a coordinator. Only managers pick the coordinator here: a
coordinator's inquiry, expedited or not, is saved unassigned for a manager
to assign.

**Automatically, on save:**
- The GHL contact is created or matched by email/phone and tagged as a
  phone inquiry. If that contact already has a deal in progress in the
  pipeline, the save stops and offers a link to it instead of creating a
  second deal. Deals in Booked or Lost don't count, so a returning client
  calling about a new event gets a new deal.
- A GHL opportunity is created in **New Inquiry** with the same details the
  web form would have filled, assigned to the coordinator.
- The draft event is created, and a note on the GHL contact records who
  took the call and what was said.
- **Expedited:** you land on the event page with the **Add room** window
  already open. Saving the hold moves the opportunity straight to
  **Planning** — New Inquiry and Contacted are skipped.
- Phone and expedited inquiries do **not** enter GHL's chase workflows.
  Whoever took the call owns the follow-up.

**Expedited everywhere else:** a red **Expedited** badge on the event page,
the Events list, the Opportunities card, and the dashboard's upcoming and
contract lists. The dashboard's contract rule tightens for them: an
expedited event is flagged only if the contract is unsigned inside three
days of the event, or unpaid inside one.

**Backfill:** the bottom of the New inquiry page lists open opportunities
that have no portal event yet — entered straight into GHL, or a website
inquiry the portal never heard about. **Create draft event** does exactly
what Step 1 would have done.

### Step 2 — Proposal (PandaDoc, from the portal)

A proposal and a contract are the same document here: you build it on the
event's **Contracts** tab (see Step 4b), and the client signs it.

**Automatically:** once the first proposal is sent, its client link (the
**Customer View** link) is written to the opportunity's **Proposal Link**
field in GHL. When the order changes and you send a second proposal
covering the remaining balance and the new items, its link goes to
**Revised Proposal Link**, so the first one is kept. A third one replaces
the second in Revised Proposal Link. GHL workflow emails can use
`{{opportunity.proposal_link}}` and `{{opportunity.revised_proposal_link}}`.
Voided or declined proposals don't count: if the first one is voided and
re-issued, the new one becomes the proposal. Both links also show on the
event page and in the client's "Documents and payment" section.

**Send the link from the portal:** once the proposal is approved, email or
text the link to the client from the chat bubble using a snippet with
**Proposal** in its name (e.g. "Proposal Email" or "Proposal Text"). Sending
it moves the opportunity to **Proposal Sent**, which starts GHL's proposal
follow-up chase. Approving the proposal in PandaDoc does not — the client
hasn't received anything yet at that point. Already at Proposal Sent,
Booked, or Lost? The stage is left alone.

### Step 3 — Rooms are reserved

**You do:** open **Room Calendar**, create a reservation, and in the window:
- pick the room(s), date, and times (the date fills in from the
  opportunity's date of interest);
- choose the portal event in **Linked Event**;
- pick the **Event Coordinator** (the list shows GHL staff coordinators only).
  Managers only: for a coordinator the field shows the linked event's
  coordinator, and the reservation takes it.

**Automatically:**
- Linking a reservation to an event moves the GHL opportunity to
  **Planning**. GHL's internal tasks and notifications key off this stage.
- Picking a coordinator assigns them to the opportunity **and** the contact
  in GHL (so the contact's Assigned To matches), emails them
  that the event is theirs (with the date, contact, and a link to the event
  page; not sent when you assign yourself or re-pick the same person), and they
  become the event's **Coordinator** in the portal.
- Reservations start as **held** (faded and dashed on the calendar). Flip
  them to **booked** from the event page's Room bookings section, or let the
  contract's first payment do it (Step 4b).

You can also add rooms straight from the event page with **Add room** under
Room bookings. For a multi-day event it shows each day of the event as a
button: tick the days you need and the same room and times are held on each
(every day becomes its own booking). Each day in Room bookings also has its
own **Add room** button, which opens with that day already ticked. The
window shows that room's other bookings on each day you ticked and won't
save while any of them overlaps.

### Step 4 — Event prep in the portal

**You do:** work the event from its page under **Events**. Every event
screen has the same row of tabs at the top: **Coordinator Steps** (where an
event opens, see the Screen guide), **Event Details**, **Contracts**,
**Checklist**, and **Schedule & Notes**. The items below are on **Event
Details**:

- **Event summary** — arrival time, meeting location, guest count, activity
  passes, parking passes, storage bins. Managers also see and edit the
  event's Value. The **Coordinator** can be reassigned here at any time.
- **Primary contact and conversations** — the top of the Event facilitator
  card shows the person who inquired (name, email, phone, refreshed from GHL
  each time the page opens). The speech-bubble button opens a full-screen
  view: their full GHL email and text history on the left, and the
  reply box (with the snippet menu above it) on the right, tall enough to
  read a whole email before you send it. On a small screen the reply box
  sits under the history instead. Close it with the X or the Esc key. Replies go out **through GHL**, so they
  land in the same conversation thread the sales team sees. Notes:
  - When the client replies to one of your emails, their reply shows up here
    as its own message (reopen the drawer to refresh). Only what they typed
    is shown — the quoted copy of your email underneath is left out. Their
    spacing and lists come through as they wrote them, with answers they
    indented under a question shown indented under it.
  - Past emails show their paragraphs, bullets, bold and links as they were
    sent. Pictures are left out. In a very long history, the oldest emails
    may show as plain text.
  - The Email/SMS picker starts on whichever channel the contact last used
    to reach us. A channel the contact has marked Do Not Disturb (texted
    STOP, unsubscribed from email, or had it switched on in GoHighLevel) is
    removed from the picker with a note saying why. If GoHighLevel can't be
    reached to check, the message isn't sent; try again in a moment.
  - **Emails are written in a small formatting editor**: bold, italic,
    underline, bulleted and numbered lists, and links (the toolbar above the
    box, or ⌘B / ⌘I / ⌘U / ⌘K). What you see in the box is what the client
    gets. Text pasted from Word, Google Docs or a web page keeps its
    paragraphs, lists, bold and links but takes the email's own font, so
    every email looks the same; pictures and tables are left out. Texts
    (SMS) stay plain, and an email you've started is kept if you switch to
    SMS and back.
  - **Insert snippet** drops one of GHL's saved snippets into the message
    at your cursor, with its formatting (bold, lists, links) and the merge
    tags already filled in, ready to edit. Sending a message with an **EC Welcome** snippet in it tags the contact
    `coordinator-intro-sent`, which starts GHL's Step 3 coordinator
    follow-up chase — so send the welcome email from here (or from GHL),
    never from your own mailbox. Likewise, sending a **Proposal** snippet
    moves the opportunity to Proposal Sent and starts the proposal chase. "Refresh from GHL" inside the menu picks up
    snippets you just edited in GHL. Tags you can use when writing a snippet
    in GHL:

    | Tag | Fills in with |
    | --- | --- |
    | `{{contact.first_name}}`, `{{contact.last_name}}`, `{{contact.name}}`, `{{contact.email}}`, `{{contact.phone}}`, `{{contact.company_name}}` (or `{{business.name}}`) | The contact |
    | `{{opportunity.assigned_to}}` | The coordinator assigned to the event, or to the contact if the event has none |
    | `{{user.first_name}}`, `{{user.last_name}}`, `{{user.name}}`, `{{user.email}}` | You, the person sending. If your portal login doesn't match a GHL user, the assigned coordinator is used instead |
    | `{{opportunity.groupevent_name}}` | The event name |
    | `{{opportunity.event_date}}` | The event date, written out (November 20, 2026, or November 20–22, 2026 for a multi-day event) |
    | `{{opportunity.portal_link}}` | The client's portal link (only once the portal has been launched) |
    | `{{opportunity.proposal_link}}` | The client's link to the first proposal (the same link shown as **Proposal link** on the event page; only once it has been sent) |
    | `{{opportunity.revised_proposal_link}}` | The client's link to the latest revised proposal (an order change), once one has been sent |
    | `{{opportunity.final_balance_link}}` or `[FINAL BALANCE LINK]` | The client's link to pay the event's **Final Payment** contract. Fills in once that contract is sent, until it's paid |
    | `{{opportunity.final_invoice_link}}` or `[FINAL INVOICE LINK]` | The same contract, paid or not |

    If a tag can't be filled in (no coordinator assigned yet, portal not
    launched, or a tag the portal doesn't know) it stays in the message as
    `{{…}}` and an amber warning lists it under the message box. Replace it
    with the real text before sending, or it reaches the client as a blank.

    Other words in square brackets, like `[Event-specific questions]`, are
    **not** tags. They mark a spot for you to write in yourself. Send stays off until you replace or delete each one
    that came with a snippet. If `[FINAL BALANCE LINK]` is still there,
    the event has no unpaid Final Payment contract yet: on the **Contracts**
    tab, create one with a Final Payment template and send it, then reopen
    the conversation and insert the snippet again.
  - **Who the email comes from:** an email you send from here arrives
    from you, with your name and email address as the sender, whoever the
    contact's assigned coordinator is.
  - **Email signature:** every email you send from here ends with the
    signature saved in GHL for the contact's assigned coordinator — normally
    you, because assigning an event's coordinator also assigns its contact.
    The checkbox beside Send names whose signature it will be; untick it to
    send without one. If you're covering for someone, it names them: GHL
    always signs with the assigned coordinator, whoever sends. A contact
    with no coordinator assigned gets no signature, and texts never do.
    Signatures are written and changed in GHL, not in the portal, and the
    portal can't show a preview of them.
  - The notepad button (red badge = note count) opens the contact's **GHL
    notes**; notes you add there save to GHL under your name.
  - The tasks button (badge = open tasks) opens the contact's **GHL
    tasks**: create tasks with a due date and assignee, and check them off,
    exactly as in GHL.
  - The note and task counts are the ones the portal saw the last time
    someone opened those buttons, so a note or task added straight in GHL
    shows up in the count once someone opens it here. The drawers
    themselves always show everything.
- **Pause follow-ups** — GHL's chase workflows keep nudging a contact who
  has gone quiet, but a phone call never reaches GHL, so the nudges would
  keep going. Pause follow-ups (in each Opportunities card's Actions menu, in the
  conversations drawer, and on the event page's contact card) stops them:
  it tags the contact in GHL, leaves a note with who paused and why, and
  shows an amber **Paused** badge with a Resume link. The contact keeps
  their place in the cadence and skips messages until resumed. A pause
  never expires on its own — it ends when someone resumes it, when a
  contract is signed, or when GHL shows the deal Booked or Lost. One pause
  covers every open opportunity that person has. The dashboard's **Paused
  follow-ups** section lists anyone paused longer than 14 days.
- **Event facilitator** — the client's on-site contact when someone other
  than the inquiry contact runs the event day (common for large corporate
  events). Tick **"Same as the event's current contact"** when there isn't
  a separate person. Saving pushes the details to GHL so staff can message
  the facilitator from Conversations. Clients can submit this from their
  portal too; those arrive flagged **needs review**.
- **Meal times and selections** — plan the menu before any contract
  exists. **+ Add meal**, give it a name (Breakfast, Lunch, Reception…) and
  a time, then **Pick from the catering list** and switch on the items for
  that meal. The list is the catering part of the PandaDoc catalog — the
  same items and prices the contract form offers — and you can search it or
  narrow it by category. Each item starts at the event's guest count; change
  the quantity as needed. You see each item's price, a per-meal estimate and
  a menu estimate. Nothing is stored until you click **Save menu** (an
  "Unsaved changes" note shows until you do). The client sees the meals,
  times and item names on their portal, in time order, **never the
  prices**. This is a planning list only: it does not create or change a
  contract, and the contract's Food & Beverage rows are still entered on
  the Contracts tab.
- **Room layout** — a placeholder box for now, on the event page and on
  the client's portal; what it collects is still being decided. Hide it
  from the client under **Client Card** until then if you prefer.
- **Client Card** — at the bottom of the same card as the facilitator, a
  list of every card on the client's portal page (Action checklist,
  Contracts, Event summary, Coordinator contact, Documents and payment,
  Event facilitator, Vendors and uploads, Room layout, Meal times and
  selections), each with a **Show / Hide**
  switch. Hide a card and the client no longer sees it on their portal;
  switch it back to Show and it returns. Each click saves on its own, and
  every card shows unless you hide it. The banner with the event name,
  date, arrival time and meeting location always shows, and so does the
  Event Schedule tab.
- **Checklist** — apply a checklist template, then tailor items per event
  (client-visible vs internal, required vs optional). The default template
  includes a "Provide your event facilitator's contact info" section —
  delete it when there's no separate facilitator.
- **Schedule & Notes** — build the event-day schedule from the whitewater
  day template. Text fields accept merge tags that fill in per event. Notes
  keep bold, italic, lists, links, and pictures; text pasted from elsewhere
  keeps its paragraphs and lists but takes the portal's own font and colors.
- **Room bookings** — confirm held rooms as booked. They also book on
  their own at a contract's first payment (Step 4b). A multi-day event lists
  its rooms under each day. A room that isn't on one of the event's days is
  marked **Not an event day**, with a **Move rooms** button that lines the
  rooms back up with the event (see *Changing the date* below). A setup room
  booked the day before on purpose can stay where it is.

**Automatically:**
- Opening the event page refreshes it from GHL first (name, type, date of
  interest, contact, coordinator, proposal link, guest counts, value). If
  someone changed the date of interest in GHL, the event's dates follow (a
  multi-day event keeps its length) but its rooms stay where they are and
  are marked **Not an event day** until you move them.
- Saving the Event summary writes guest count, pass and bin counts, and
  Value back to the GHL opportunity.
- Reassigning the coordinator updates the assigned user on both the
  opportunity and the contact in GHL.

### Changing the date, and multi-day events

**You do:** click the date under the event's name at the top of its page
(or **Change dates** in the Event summary). In the window:

- set the new date. For an event that runs more than one day, tick **Runs
  more than one day** and set the **Last day**. Moving the first day moves
  the last day with it, so the event keeps its length.
- check where each of the event's rooms will go. Each room keeps its times
  and moves to the same day of the event: a room on the first day goes to
  the new first day, a room on the second day to the new second day. Next
  to each one the window says whether that room is free then, checking the
  room calendar as you go.
- sort out anything in red. A room that's taken on the new date shows who
  has it. Pick another room (rooms that are also busy then say so), leave
  it on its old date to deal with later, or release it. The window won't
  save while a room is still in red.
- a room on a day the new dates no longer include (the event got shorter),
  or one that wasn't on an event day to begin with (a setup day), stays
  where it is unless you move or release it.
- hold rooms for the other days, right in the same window. Under each room,
  **Same room on …** holds that room at the same times on the event's other
  days (the usual case when an event grows from one day to several). **Add a
  room** adds a row where you pick the day, the room, and the times. An
  amber note lists any day that still has no rooms. New rooms are checked
  against the room calendar like the others and are saved as held; **Remove**
  takes a row back out before you save.

Click **Save dates** (or **Save rooms** when only rooms changed). If a room was taken by someone else in the moment
before you saved, it stays where it was and the window tells you which one;
it's marked under Room bookings for you to move by hand.

**Automatically:**
- The new first day is saved to the GHL opportunity's date of interest.
  If GHL won't take it, nothing changes and the window says why. Try again
  in a minute. (The last day of a multi-day event is kept in the portal only;
  GHL has one date.)
- The client's portal, the dashboard, and the events list show the new
  dates. A multi-day event shows its whole span (October 16–18, 2026), and
  stays under **Today's events** on the dashboard every day it runs
  (Day 2 of 3).

**Contracts don't change.** A contract already sent still shows the old
date. If it's unsigned, edit it on the Contracts tab and re-send it: the
sub-heading boxes suggest each of the event's days. A signed contract was
signed for the old date, so agree the change with the client and send a new
contract if one is needed.

### Step 4b — Contract (PandaDoc, from the portal)

**You do:** on the event's **Contracts** tab, click **New contract**. The
name starts as the event date, group name, and contact name (for example
`12-31-2026 - Acme Retreat - Dana Lee`); change it if the contract is
something narrower (an event-order change, a 50% deposit — as many per
event as needed). Pick a PandaDoc template, write any description or terms,
add the **items and prices** it covers (below), confirm the recipient
(prefilled from the GHL contact), and click **Create and send**. The client
signs it inside their portal (Step 6). Nothing goes through GHL.

**The conversation beside the form.** On a wide screen, the client's emails
and texts open to the right of the form when you start or edit a contract,
so you can fill it in while you read them.

- **Search messages** shows only the messages with every word you type, with
  the words highlighted. **Show in conversation** takes you back to the whole
  thread at that message.
- **Reply** opens the usual reply box, with snippets. The contract you're
  filling in stays as it is.
- **Full screen** gives the large view; **Back to side by side** returns.
- **Hide conversation** closes it, and the portal remembers that choice for
  your next contract in the same browser. **Show conversation** brings it
  back, and also works with no contract form open. A reply you started is
  kept until you leave the page.
- When the panel opens by itself, a **New reply** flag on the pipeline stays
  until you click in the panel or scroll it.
- On a smaller screen it doesn't open by itself. **Show conversation** opens
  it over the form, and closing it brings the form back.

**Items and prices.** Once you pick a template, the form shows the same
tables the template has in PandaDoc, under the same headings — for example
**Item**, **Rentals**, and **Food & Beverage Items**. Put each item in the
table it belongs in, exactly as you would in PandaDoc: the table decides
the taxes and fees. Food and drink go under **Food & Beverage Items**, which
is where PandaDoc adds the catering service fee and the food and beverage
tax. The catalog keeps the two apart: **Add from catalog** in the Food &
Beverage table offers only the catering categories, and in every other
table it offers everything except catering, so a bin rental or a venue
can't land in the food table by accident (and food can't land outside
it). On a template with no Food & Beverage table the picker offers the
whole catalog. The form still warns you if a catering item is already
sitting in another table.

- **Add from catalog** opens the PandaDoc catalog (passes, venues, parking,
  catering, and the rest). Search or pick a category, click **Add**, then
  set the quantity on the row. The search matches every word you type, in
  any order, against the item's name, description and category, so "bin"
  finds both bin rentals. The Food & Beverage table's picker holds only
  catering; the other tables' pickers hold everything else (bins and
  craft kits are under **Miscellaneous**). Items with no category in
  PandaDoc are listed under **Other**, outside the food table. The name and price come from PandaDoc and
  can't be changed here — managers set prices in PandaDoc's catalog, and a
  price changed there shows up here within a few minutes.
  The description is shown as plain text and can be edited on the row (for
  example to note the client's buffet choices). Left alone, it goes to
  PandaDoc with the catalog's own formatting.
- **Add custom row** is for anything that isn't in the catalog (a waived
  fee, an outside-food charge). You type the name and the price.
- The **sub-heading** box above a table's rows is for the event day, the
  way the table used to be retitled in PandaDoc ("Friday, November 20th -
  9:45am arrival"). A new contract starts with the event's date filled in;
  clear it if you don't want it. Clicking in a sub-heading box offers each of
  the event's days to pick from. For a multi-day event, click **Add another
  group**: it starts with the next day's sub-heading.
- Templates with a **checklist of options** (the education programs on the
  EA Group templates: "Choose One (1) of the Options Below") show the
  options as checkboxes. Tick the one the group chose before you send, so
  the contract arrives with the choice already made.
- Rows a template already contains (a cleaning fee, a nights-stay line)
  appear as custom rows you can edit or remove.
- The form shows a **subtotal** only. PandaDoc works out the taxes and
  fees, and the full total appears on the contract once it's created.

**Automatically:**
- The portal builds the PandaDoc document from the template: your line
  items become its pricing table and the event, contact, and coordinator
  details fill its fields. The document is sent silently — PandaDoc only
  emails the client if you tick "also email from PandaDoc".
- Every contract stays on the event: name, terms, items, status, PandaDoc
  link, signed date. The Event summary lists them with a status pill and two
  links: **View in PandaDoc** (managers only, needs a PandaDoc login) and
  **Customer View**, the customer's own public PandaDoc link — no login
  needed. Clicking it **copies** the link (you'll see "Copied!") instead of
  opening it, so you can paste it to the customer without your own visit
  showing up as theirs. It appears once PandaDoc has
  sent the contract (not for drafts or ones awaiting approval). The
  Contracts tab shows the full history, totals, **Refresh status**, **Open
  in PandaDoc** (managers only), and the archived **Signed PDF** once
  executed.
- **When the client signs:** the GHL opportunity moves to **Booked** and
  the signed PDF is archived. This happens the moment they finish signing in
  the portal, or on the next refresh of the event page. The rooms stay
  **held**: signing doesn't book them.
- **When the first payment comes in:** every held room on the event flips
  to **booked**. A payment is the client paying on PandaDoc's payment step
  right after signing, or anyone marking the document paid in PandaDoc. The
  contract card then says **Paid in PandaDoc** and when the rooms were
  booked. A later contract's payment (an addition, the final payment) books
  any rooms held since, and leaves booked ones alone.
- **Paying by check:** a signed contract still waiting on payment has a
  **Paying by check** button on its card. Use it for a group that's allowed
  to pay by check (or any way outside PandaDoc): it books every room still
  held on the event right away, moves the opportunity back to **Booked** in
  GHL if it had moved on, and marks the contract **Paying by check**, with your
  name and the time, so everyone can see why PandaDoc still says unpaid.
  They can simply close PandaDoc's payment screen after signing. When the
  check arrives, mark the document paid in PandaDoc. **Not paying by check**
  undoes the mark, but it doesn't put the rooms back on hold; do that under
  Room bookings if needed.
- **Payment plans (installments):** if a contract's payments are split into
  installments in PandaDoc, PandaDoc keeps it at "Waiting for payment" until
  the last installment is paid and doesn't tell the portal about the ones
  before. So when the client pays the first installment, click **First
  payment received** on the contract's card. Like Paying by check, it books
  the event's held rooms right away and shows your name and the time.
  PandaDoc marks the contract Paid by itself after the last installment.
  **Undo first payment** removes the mark and leaves the rooms as they are.
- **If one of those steps doesn't go through** (GHL was down for a
  moment, say), the contract shows an amber **Still to do** list instead of
  the green signed note. The portal tries again on its own every few
  minutes as people use it; **Refresh status** tries again right away. Once
  everything is done, the green note appears.
- **Editing before signature:** an unsigned contract (Awaiting PandaDoc
  approval, Awaiting signature, Viewed by customer, or a Draft left by a
  failed send) has an **Edit** button. The same form opens prefilled;
  saving updates the PandaDoc document and re-sends it. The client's earlier
  signing link stops working and their portal shows the revised contract.
  Template and recipient can't change — send to someone else with a new
  contract. Signed contracts can't be edited: changes after signing are a
  new contract (order change, final payment).
- **Approval workflow:** if the template has an approval step in PandaDoc,
  the portal shows **Awaiting PandaDoc approval** and the client sees
  *Being finalized* with no sign button. A manager approves it from the
  **Contracts** page, where anything waiting sits at the top of Open with an
  **Approve in PandaDoc** button. Danielle and Sarah are emailed when a
  contract starts waiting, with a button that opens it in PandaDoc, and it
  shows on every manager's bell. Once approved, the portal opens it for
  signing on the next refresh, and the event's coordinator gets an email and
  a line on their bell. The client isn't emailed automatically: launch their
  portal if you haven't yet, then send them the link from Conversations.
- **If the manager rejects it** in PandaDoc (with or without a note), the
  portal picks that up on its next refresh: the contract shows
  **Rejected by manager** with a small note icon beside the badge — click
  it to read the manager's notes, who rejected it, and when — and the
  event's coordinator gets an email with the same notes and a link to the
  contracts. The event's Contracts tab shows the notes in full under the
  contract. Edit the contract and re-send it; it goes back through
  approval, and the rejection and notes clear once it's on its way. On the
  Contracts page, rejected contracts have their own status filter and sort
  together right after the ones waiting for approval.
- **Event value = contracts combined.** After every contract is created,
  edited, or changes status, the event's **Value** becomes the sum of its
  live contracts (declined, voided, and failed ones don't count) and is
  written to the GHL opportunity. Until the first contract exists, the
  manually entered value stands.
- **Payments:** the standard templates have a payment step after signing.
  A signed-but-unpaid contract shows as **Signed** with "Payment pending",
  and its card says the rooms stay held until it's paid. **Refresh status**
  checks PandaDoc for the payment right away; the event page checks each
  time it opens. A contract whose template has no payment step shows "No
  PandaDoc payment", and its rooms wait for **Paying by check** or for you
  to book them under Room bookings.
- Failed sends stay listed as *Failed* with PandaDoc's message so the
  template or setup can be fixed and the send retried. Only failed
  contracts can be removed.

### Step 5 — Portal launch

**You do:** launch the portal once the proposal is approved and before you
send it to the client, so your message can tell them they'll find the
contract in their portal. The checklist and schedule don't have to be
finished first: the client sees those sections fill in as you build them.
Use the launch action at the bottom of the event page and tick the confirmation.

**Automatically:**
- The portal generates the client's private portal link and records the
  launch time.
- The link is written to the opportunity's **Portal Link** field in GHL.
- **The portal does not email the client.** GHL workflows send the link by
  email or text using that field — client messaging stays in GHL.

**How long the link works:** until 30 days after the event's last day, so
clients can still reach their contract and uploads right after the event.
The event page shows the date under **Launch preview → Link expires**. An
event with no date yet doesn't expire. After that, the link shows a page
asking the client to contact their coordinator.

**If a link was forwarded or shared by mistake** (managers only): open
**Launch preview** on the event page, tick the confirmation and click
**Reset portal link**. The old link stops working right away, and the new
one goes to the opportunity's **Portal Link** field. Send it to the client
through GHL.

### Step 6 — The client works their portal

**The client** opens their link (no login) and can:
- see the event summary, arrival details, and their coordinator's contact info;
- read each checklist section and mark it **ready for review**;
- upload files (insurance, logos, rosters — stored privately). PDFs and
  photos (JPG, PNG, HEIC) up to 25 MB each, and up to 100 files or 500 MB per
  event; anything else gets a short note saying why it wasn't saved;
- submit vendors;
- submit or update their **event facilitator's** contact info;
- **review and sign contracts** — each contract shows its items and total
  with a *Review and sign* button that opens PandaDoc's signer right in the
  portal, no email or PandaDoc account needed. When they finish, the portal
  confirms it immediately (opportunity Booked, PDF archived) and shows the
  contract as **Signed**. PandaDoc then asks for the payment, and the rooms
  book once it's made; the client is told their rooms are confirmed once
  their first payment is received;
- open proposal, contract, invoice, and payment links ("Documents and
  payment");
- see the planned **meal times and selections** (names only, no prices) and
  the **room layout** card;
- view the event-day schedule.

A card the coordinator has hidden under **Client Card** on the event page
(Step 4) is left off the client's page.

**Automatically:** client submissions (uploads, vendors, facilitator
details) are flagged **needs review** and surface on the dashboard's work
queue and the event page. A checklist section the client marks ready shows
as a **checklist** count beside the event on the Events list and in the
checklist box on the event page. Portal views are counted.

### Step 7 — Review and event day

**You do:** clear the review queue (mark uploads, vendors, and checklist
items reviewed), keep the schedule current, and run the event. Reviewing is
portal-only — nothing syncs to GHL or notifies the client.

### Step 8 — After the event

- Won business lives in **Opportunities → Won**: won opportunities as a
  contact list, filterable by when the event happened — the starting point
  for rebooking outreach. It opens on the **past year**; pick **All time** or
  your own dates for older business. Long lists show the first 200 rows and
  a **Show all** link. The list is refreshed from GoHighLevel every few
  minutes, so a deal won moments ago can take a few minutes to appear.
- Past events stay in **Events** under its past filter.

### Events booked in Salesforce

Events booked before the move to GoHighLevel can be brought into the
portal so they show up with everything else. A manager runs it from
**Admin → SF Migration → Booked Salesforce events → Pull and import**.

- It picks up every event that is **booked in Salesforce and dated today or
  later**. Each one becomes a draft event marked **From Salesforce**, with
  the event name, date, guest count and client contact from Salesforce.
- The coordinator is the event's Salesforce owner, when that person has a
  GoHighLevel login. Otherwise the event comes in **unassigned**, and a
  manager picks the coordinator on the event page.
- **Nothing is created in GoHighLevel and no client is emailed.** These
  events have no GoHighLevel contact or deal yet, so Conversations, Notes
  and Tasks aren't available on them.
- The event page has a **From Salesforce** box: the Salesforce owner,
  company, stage, venue, rental time, activities and the PandaDoc
  documents (managers see the totals and can open them in PandaDoc).
- On the **Coordinator Steps** tab, the welcome and the proposal steps
  show as done in Salesforce. **Contract signed** and **First payment**
  tick only when a PandaDoc document shows it. Everything after that stays
  open: rooms, event details, launch, checklist, schedule and reminders.
  Booked events usually still need a final headcount, the remaining balance
  and catering, so work through the steps as usual.
- **Rooms are booked by the import** when Salesforce has a facility and a
  rental time for the event: each facility is booked (as **booked**, not
  held) on the Room Calendar for the Salesforce rental time. The portal's
  rooms carry the same names as Salesforce's facilities, plus **Jack's
  Garage**, which Salesforce doesn't have. If a room is already taken at
  that time, the import leaves it out and says so when it finishes: book
  something else from Room bookings. An event with no facility or rental
  time in Salesforce gets no rooms; add them from Room bookings.
- Running the import again never changes an event's rooms, so rooms you
  moved or released stay that way.
- Running the import again adds new bookings and refreshes the Salesforce
  box on events already here. Anything you changed in the portal stays. If
  an event is no longer booked in Salesforce, its box turns red to say so.
- The company's page in **Companies** links each imported booking to its
  event (**Open in the portal**).
- Imported events show on the **Events Calendar** on their date, in their
  coordinator's color, marked **Salesforce** where a room would be. Click
  one to see the Salesforce rental time and facility. Once it has rooms
  (booked by the import or by you), the rooms show instead, and it appears
  on the Room Calendar too.
- There's no **Contracts** tab on an imported event. Its contracts were
  signed in Salesforce and are listed in the **From Salesforce** box. New
  contracts can be made once the event is moved into GoHighLevel.

### Deleting an event (managers only)

Deleting from the event page removes the event and everything attached
(checklist, vendors, uploads, schedule, linked reservations), clears the
opportunity's Event Planning App ID and Portal Link fields in GHL so the
inquiry flow can run again, and disables the client's portal link. The GHL
contact and opportunity are otherwise untouched.

---

## 3. Screen guide

### Coordinator side

| Screen | What it's for |
| --- | --- |
| **Dashboard** | Covers whoever the top bar's **Viewing** choice shows: managers see the whole portal; a coordinator starts on their own events — the tiles count those events, every list below shows only those, and there is no coordinator filter — and can switch to **All coordinators** (with the coordinator filter) or to one coordinator. The Integration review tile is managers only, since they act on it from the logs. Metric tiles, then a filter row (the same coordinator, group size, event date, and group type filters as Opportunities, plus **My events** to see only your own; the coordinator part only when viewing everyone), then: **Vendor submissions** awaiting approval; **Upcoming events** split into today (including multi-day events already under way, shown as Day 2 of 3) and the next seven days; **Contracts** with recently signed ones and a red **Needs attention** list — launched events within three weeks with no signed contract and, inside two weeks, signed-but-unpaid ones (shown as **Signed, check pending** when every unpaid contract is marked Paying by check, or **Signed, installments pending** when one is on a payment plan with its first payment marked), with an **All upcoming** switch that lists every launched event still missing a signed contract however far out; **Paused follow-ups** older than 14 days. The filters narrow every list; the metric tiles stay portal-wide for managers. |
| **Events** | Portal events, newest first, 50 to a page. Managers see every event; a coordinator starts on the events where they are the coordinator and can switch to everyone's or another coordinator's with **Viewing** in the top bar (an event is a coordinator's once a manager picks them as its Event Coordinator — when reserving rooms, at phone intake, by reassigning on the event page, or from the coordinator tab on an Opportunities card). An event with no coordinator yet only shows when viewing everyone. Pages are 50 to a page with Previous/Next at the bottom. Status filters (Draft, Launched, Past) show how many events each holds, and the search box finds an event by name, type, or coordinator across every page. An event with checklist sections the client has marked ready for review shows a **checklist** count, and one with vendors waiting shows a **vendor** count. Open one to work it. |
| **New inquiry** | Phone intake form (creates the GHL contact and opportunity, then the draft event; Expedited opens the room-hold window) and the backfill list of GHL opportunities without a portal event. |
| **Event page** | Summary (with the contracts list), coordinator, primary contact with the conversations, notes, and tasks buttons and the follow-ups pause switch, facilitator, room bookings, launch, review queues. |
| **— Contracts** | PandaDoc contracts for the event: create, edit unsigned ones, history with status and totals, signed PDF, refresh status. |
| **— Checklist** | The event's checklist. |
| **— Schedule & Notes** | Event-day schedule grid and sectioned notes. |
| **Contracts** | Every PandaDoc contract in one list. **Open** holds anything not yet signed, with contracts waiting for a manager's approval at the top and, for managers, an **Approve in PandaDoc** button that opens the document directly (coordinators see the status but no PandaDoc buttons); **History** holds signed, declined, and voided ones. Search by contract, event, or customer name; filter by coordinator (when viewing everyone), status, and event date. Click a **column heading** (Contract, Event date, Coordinator, Customer, Status, or Amount) to sort the list by it: click again to reverse it, and a third time to go back to the usual order. Sorting by **Status** keeps each status together — on Open, everything waiting for approval, then failed and draft ones, then awaiting signature, then viewed; on History, signed, then signed but unpaid, then declined, then voided. The sort stays on while you filter, search, or switch tabs. Managers see every event's contracts; coordinators start on their own and can switch with **Viewing** in the top bar. Statuses come from PandaDoc's updates and a background check, so they can lag a few minutes; **Refresh statuses** re-reads open contracts from PandaDoc now (if PandaDoc is slow, the page says so and finishes the rest in the background). |
| **Room Calendar** | The reservation board; where events get rooms and coordinators. It shows 7 a.m. to 11 p.m.; scroll down for evening bookings. Festival and blackout dates in the week or day you're looking at show in a red (blackout) or amber (heads-up) bar above the rooms. |
| **Events Calendar** | Month calendar of assigned events, colored by coordinator (the same colors as on Opportunities). Managers see every coordinator's events, with legend chips to filter by coordinator; a coordinator starts on the events reserved in their name, with no legend, and can switch to everyone's (with the legend) or another coordinator's with **Viewing** in the top bar. Click a chip to see every room booked that day with times and held/booked status, and an **Open event** link. Events brought in from Salesforce that have no rooms yet show too, marked **Salesforce**; their pop-up shows the Salesforce rental time and facility instead of rooms. The legend chips show that month's workload. A **Columns** toggle shows the original one-column-per-coordinator view with a date range (one column for a coordinator). **Festival and blackout dates:** **Add festival or blackout date** marks days that aren't a client event, like Tuck Fest, with no opportunity behind them. Give it a name, the first and last day, optional notes, and a type: **Blackout** (don't book groups; the days are tinted red) or **Heads-up** (groups can still book; amber). It shows as a band on every day it covers, for everyone whoever's calendar they're viewing, and on the Room Calendar. Click a band to change or delete it. Anyone on staff can add them. They send no emails and don't block a booking on their own; they're there so nobody books into them by mistake. |
| **Opportunities** | The GHL pipeline, one stage at a time. Managers see every opportunity; a coordinator starts on the ones assigned to them in GHL (the portal assigns the opportunity and the contact together when a coordinator is picked), on both the Pipeline and Won tabs — stage counts, new-reply dots and the coordinator row count only those — and can switch to everyone's or another coordinator's with **Viewing** in the top bar. An inquiry nobody has picked up yet only shows when viewing everyone. Layout: stage tabs with counts above that stage's cards, a search box that filters by name, contact, email, phone, or coordinator, and a filter row under the tabs for **coordinator** (including Unassigned), **group size** (a guest-count minimum and/or maximum), **event date** (from/to), and **group type** (the inquiry type). Filters and search combine, the tabs switch to per-stage match counts while any are active, and the choices stay in the page address so they survive switching stages. Every coordinator has a color of their own, the same one they have on the Events Calendar. Each card has a small tab above it with the coordinator's name in their color, and the color carries on down the card's left edge; unassigned cards have a grey **Unassigned** tab. Managers can click the name on the tab (or **Unassigned**) to assign or change the coordinator. The small pencil on the tab shows it can be clicked, and **Change coordinator** in the card's **Actions** menu does the same. Pick a name from the list and confirm. That updates the opportunity and the contact in GHL and emails the coordinator, the same as picking a coordinator when you reserve rooms. For coordinators the tab is just a label. Cards are in event-date order, soonest first (dates already passed come first; cards with no date come last). Above the cards, a row of names shows how many cards each coordinator has in that stage. Click a name to see only their cards, and the stage tabs then count their cards in every stage (click the name again to show everyone). Colors are handed out automatically: a new coordinator gets a color nobody else has, and nobody else's changes. Each card is titled with the group or event name (or the company when no group name was given) and shows the contact, company, event date, guest count, and group type. A **stage guide** explains what has happened and what to do next. Each card has two buttons along the bottom. **Conversations** opens the email and text thread. **Actions** opens a list where each choice says what it does: **View inquiry** (everything the contact put on the website form, or a coordinator recorded by phone), **Notes**, **Tasks**, **Edit contact details** (fix a mistyped name, email or phone), **Change coordinator** (managers), **Pause follow-ups** (or **Resume follow-ups**), **Move to stage**, and **Open event steps** once the event exists in the portal. **Move to stage** lists every other stage; pick one and confirm, and the card moves to that tab straight away. Some moves set things off, and the menu says so before you confirm: moving to **Proposal Sent** starts GHL's proposal follow-up chase (so only move it there once the client actually has the proposal), and moving to **Booked** only changes the stage (rooms are still booked by the contract's first payment). Moving to **Lost** asks for a reason — optional, but it's saved as a note on the contact in GHL so everyone can see why the deal ended. A column of status badges down the right side of each card shows what needs attention (see **Opportunities card badges** below). When a client writes in (email, text, chat), their card gets a blue **New reply** badge and a red dot on the conversations button, and the stage tab gets a red dot too, so you can see at a glance which stages have clients waiting. Opening that contact's conversations (or replying) clears it. In the conversations, links in emails and texts show as a small chip with the site's name instead of the full address. Click the chip to open the link in a new tab, or hover over it to see the whole address. The **Won** tab is the contact list for rebooking. |
| **Manual** | This guide. Opens in a new tab from the **?** beside the theme switch. |

### Coordinator Steps (the first tab on every event)

Opening an event lands on **Coordinator Steps**: where the event is in the
process and the one thing to do next. The top box shows how many steps are
done and names the next step with a button that takes you to where you do
it. Below it, every step is listed in six stages.

| Stage | Step | Ticks itself when |
| --- | --- | --- |
| 1. Reach out | Coordinator assigned | The event has a coordinator |
| | Welcome sent to the client | Someone wrote to the client by hand, an **EC Welcome** snippet was sent, or the deal has moved past New Inquiry |
| 2. Plan | Room held | A room is held or booked for the event |
| | Event details filled in | Guest count, arrival time and meeting location are all set |
| 3. Proposal | Proposal created | A proposal has been sent for approval |
| | Manager approved the proposal | PandaDoc shows it approved |
| | Client portal launched | The portal is launched |
| | Proposal sent to the client | A **Proposal** snippet was sent, the deal is in Proposal Sent, or the client has opened the proposal |
| 4. Booked | Contract signed | The client signed |
| | First payment received | PandaDoc shows the payment, or the contract is marked Paying by check or First payment received |
| 5. Event prep | Client checklist set up | The checklist has at least one section |
| | Schedule and notes set up | The schedule has at least one entry |
| | Event facilitator added, if needed | The client's on-site contact is on file |
| | Client submissions reviewed | The portal is launched and nothing the client sent is waiting for review |
| 6. Client messages | Send the 3-week reminder | A **3 Weeks Before** snippet was sent |
| | 2-day reminder and day-of text | Never: GHL sends these itself |
| | Send the post-event follow-up | A **Post-Event** snippet was sent |

- **Next** marks the first step that isn't done. Only that step's button
  is the bold one; the others are still there if you want to jump around.
- **Mark done** ticks a step by hand, for anything the portal can't see: a
  phone call, a message sent from GHL, a step you handled another way.
  **Undo** takes your tick back off. A step you ticked says who ticked it
  and when. The facilitator step also has **N/A** for groups that don't
  need one.
- A step the portal ticked itself can't be unticked, because the event's
  own records say it happened.
- **Client submissions reviewed** has no Mark done: each upload, vendor and
  checklist section has its own review button, and the step ticks itself
  once they're all cleared. It reopens when the client sends something new.
- **Due dates and Overdue.** The welcome is overdue a day after a website
  inquiry arrives. The contract is due three weeks before the event and the
  first payment two weeks before (three days and one day for an expedited
  event). The 3-week reminder is due three weeks before, and the post-event
  follow-up the day after the event's last day. Other steps have no date.
- **Reminders.** GHL notifies you three weeks before the event and the day
  after it, but it does not message the client: you send those two from
  Conversations. GHL does send the 2-day reminder (an email, plus a text)
  and the day-of text on its own; texts only go to clients who agreed to
  them.
- The reminder steps tick themselves only for messages sent from the
  portal's Conversations with the snippet. Reminders sent before this tab
  existed, or from GHL, need **Mark done**.
- A Lost event keeps the same list.

### Opportunities card badges

Badges stack down the right side of each Opportunities card, most pressing
first. Hover one to see why it's there. A card with nothing to flag has none.

| Badge | What it means |
| --- | --- |
| **Don't email** / **Don't text** / **Don't email or text** (red, always first) | The contact opted out in GoHighLevel: they unsubscribed from email, texted STOP, or someone turned on Do Not Disturb on the GHL contact. The badge says which. The portal won't send on a blocked channel, so use the other one, or call. It clears once Do Not Disturb is lifted on the GHL contact. A note or a reply saying "please stop" doesn't count until someone turns on Do Not Disturb in GHL. |
| **Client waiting** (blue under a day, red after) | The client wrote last and nobody has answered them yet, counted from their latest message. GHL's automated reminders don't count as an answer, so a client who wrote back while a chase was running still shows as waiting. |
| **New reply** (blue) | A message nobody has opened in the portal yet. Opening their conversations clears it. Shown only when Client waiting isn't. |
| **Not contacted** (red) | A website inquiry more than a day old, still in New Inquiry, that nobody has written to by hand. GHL's automatic emails don't count. |
| **Quiet** (amber from 5 days, red from 10) | Someone on the team wrote to them last, by hand, that many days ago, and they haven't answered. Shown until the deal books, and not while follow-ups are paused. |
| **Event in 12d** (amber within three weeks, red within a week) | The event is close and the deal hasn't booked. Also **Event tomorrow**, **Event today**, and **Event under way**. |
| **Date passed** (red) | The event date is behind us and the deal is still open: change the date, or move it to Lost. On a Booked deal, mark it Won. |
| **Expedited** / **Phone** | How the inquiry came in. Neither gets GHL's automatic follow-ups, so whoever took the call follows up. |
| **9d in stage** (amber) | The deal has sat in its stage longer than usual: New Inquiry 2 days, Contacted and Planning 7, Proposal Sent 14. |
| **Proposal chase** (blue) | GHL is following up with them on its own. Also **Inquiry chase** and **Coordinator chase**. Grey while follow-ups are paused; amber if a chase is still running on a Booked or Lost deal. |

- Who wrote last comes from the contact's GHL conversation. Emails from
  your own mailbox and phone calls never reach it, so reply from the
  conversations drawer (or GHL), and pause follow-ups after a call.
- The badges refresh from GHL each time the Opportunities page loads; a
  conversation that just changed can take one more load to catch up.
- One contact with several open deals shows the same conversation badge on
  each of their cards.

### Admin section (managers only)

| Screen | What it's for |
| --- | --- |
| **Users** | Create and remove portal users, set roles, send password resets. |
| **Reports** | Timeframe-filtered event stats and charts, plus booked business from the Salesforce archive. No menu entry — direct link only. |
| **Integration Logs** | Every exchange between the portal, GHL, and PandaDoc, success or failure. The first stop when "something didn't sync." |
| **Settings** | Checklist and schedule templates that new events start from. Changes never touch events already set up. |
| **Companies** | Every company from the Salesforce archive, plus every company that has sent an inquiry through GoHighLevel, whatever its stage. Each one is labelled **Salesforce** or **GoHighLevel**, and you can filter by either or sort by the latest inquiry. Inquiries are grouped by company name, so several people from one company land under one company, and a company already in the archive keeps its Salesforce page with its GoHighLevel inquiries added. Small differences don't matter ("Bank of America", "Bank of America Corp." and "bank of america, inc" are one company), but abbreviations do: "BofA" starts as a different company. To fix that, open the GoHighLevel company and use **Merge into another company**: search for the right company and click **Merge into this**. Its inquiries move over, and future inquiries typed the same way land there too. The company it went into lists it under **Merged names**, with **Undo merge** if it was a mistake. Salesforce companies can't be merged away. An inquiry with no company name goes to the company most people at its work email domain belong to (someone at @bankofamerica.com with the company left blank lands under Bank of America). That only happens when most people at that domain are at one company. Personal addresses (Gmail, Yahoo and so on) never count, and an inquiry with no name and no work domain isn't listed. When companies share an email domain, the company page lists them under **Possibly the same company**, with a merge button. Check first: an event planner's domain can cover several clients. Each inquiry links to its event. Salesforce companies show contacts, booking history and live booking stats. Past events list their PandaDoc documents (contract, additions, final payment) with each one's status; click one to open it in PandaDoc, where you need to be signed in. Dollar values are manager-only. |
| **SF Migration** | Review Salesforce contacts staged for the move to GHL: pull, search, spot duplicates, approve or exclude. **Booked Salesforce events** shows how many booked events are dated today or later and how many are already in the portal, with **Pull and import** to bring the rest in (see "Events booked in Salesforce"). |

### Notifications (the bell)

The bell at the top of every page shows how many things need your attention.
Click it for the list, newest first, and click a line to go straight there.

| It says | Who sees it | What clears it |
| --- | --- | --- |
| **A client replied** | The event's coordinator (before there's an event, whoever the opportunity is assigned to) | Anyone opening the conversation |
| **Contract needs approval** | Managers | Approving or rejecting it in PandaDoc |
| **Contract approved and sent** | The event's coordinator (who is also emailed) and whoever created the contract | Opening it, or the client signing, or a week passing |
| **Contract rejected** | The event's coordinator and whoever created the contract | Editing and re-sending it |
| **Vendors, uploads, checklist sections or a facilitator to review** | The event's coordinator | Reviewing them, or the event being over |

- A client's reply opens the conversation on top of the page you're on, so
  anything you were filling in is still there when you close it.
- The bell is always about your own events, even when **Viewing** shows
  someone else's. Managers also get replies and reviews that have no
  coordinator yet.
- It checks for new items every minute while the page is in front of you.

The round button with your initials, beside the bell, shows which login
you're using and has **Sign out**.

### Whose work you're looking at (coordinators)

Coordinators can see and work every coordinator's events. The **Viewing**
button at the top of every page, beside the theme switch, picks whose work
the lists show: the Dashboard, Events, Opportunities, Contracts, and the
Events Calendar.

- **Me** is where you start: only your own events, opportunities and
  contracts.
- **All coordinators** shows everyone's, with the same coordinator filters
  managers have.
- Pick a **coordinator's name** to see just theirs.

Any event page opens for you, whoever its coordinator is, and you can work
it as usual. Two things stay with managers: **approving contracts** (in
PandaDoc) and **assigning the coordinator**. That covers the coordinator tab
on Opportunities cards, the event page's Coordinator field, the Event
Coordinator in the reservation window (a reservation you save takes the
event's coordinator), and the coordinator at phone intake.

Your choice stays for eight hours and resets when you sign out. The button
is on the desktop layout.

### Viewing the portal as a coordinator (managers only)

Managers have a **View as** button at the top of every page, beside the
theme switch. It lists every portal login with the Coordinator role (the
same list as Admin → Users), so a test coordinator you create there shows
up straight away; a login with no matching GHL user is listed by email.
Pick one and the portal shows what that coordinator sees: the Admin section and dollar values disappear, the PandaDoc approval
links and coordinator pickers go away, and the lists show that
coordinator's own work, as theirs do when they first sign in. It's there for checking a coordinator's screens without
signing in as them.

- A yellow bar across the top says whose view you're in for as long as it's
  on. Click **Back to manager view** on the bar (or in the View as menu) to
  return. You can also switch straight to another coordinator from the menu.
- While it's on you can only do what a coordinator can do: no approving
  contracts and no assigning coordinators.
- Anything you save is still **recorded as you**, not as the coordinator:
  notes, tasks, messages, and "changed by" all carry your own name.
- It turns itself off after eight hours and when you sign out. It only
  affects your own browser; the coordinator notices nothing.
- The View as button is on the desktop layout; on a phone you only see the
  yellow bar once it's on.

### Client side (no login)

| Screen | What it's for |
| --- | --- |
| **Portal overview** | Summary, arrival details, checklist, contracts with in-portal signing, documents and payment, facilitator, room layout, meal times and selections, vendors, uploads, coordinator contact. Coordinators can hide individual cards per event. |
| **Event schedule** | The event-day schedule and notes. |

---

## 4. Contracts and PandaDoc

A proposal and a contract are the same document. You build it on the event's
**Contracts** tab, a manager approves it, and the client signs it in their
portal (Steps 2, 4b and 6).

### Setting up a contract template in PandaDoc

Whitewater's existing templates (EA Group, Group with Catering, Final
Payment, the wedding ones) work as they are. If you build a new one:

- Give it one recipient role for the client (a role named Client, Customer,
  or Signer is picked automatically; otherwise the first role). The
  portal assigns the client to that role, and PandaDoc gives them every
  signature field.
- Include a **pricing table** with a visible Price column for the items.
  Use one table per tax treatment — for example one for untaxed items and
  one for food and beverage — and set that table's taxes and fees in the
  template. The portal shows each table under the heading you give its
  first column ("Item", "Food & Beverage Items"), so make the headings
  say what belongs there. The heading itself can't be changed from the
  portal; the event day goes in a sub-heading instead.
- A table with hidden Price and QTY columns and **optional** rows becomes a
  checklist of options in the portal.
- Add whichever fields you want filled automatically: the event name, type,
  date, arrival time, meeting location, attendee and pass counts; the
  contact's, coordinator's, and facilitator's name, email, and phone; and the
  contract's name, description, and subtotal. Templates built for the old
  Salesforce integration (Client first/last name, email, phone, Account
  Name, Date) are filled too. Account Name is the client's company, as
  they gave it on the inquiry (or the company on their GoHighLevel
  contact). If the inquiry left it blank, it stays blank on the contract.
- If the template has an **approval workflow**, contracts pause at
  *Awaiting PandaDoc approval* until a manager approves them in PandaDoc
  (the **Contracts** page lists them first, with a direct link). A
  rejection in PandaDoc comes back as **Rejected by manager**, with the
  manager's notes behind the note icon and emailed to the coordinator.
- If the template has a **payment step**, clients are asked to pay right
  after signing, and that payment is what books the rooms. Leave it on for
  groups that pay by check too: they close the payment screen and you mark
  the contract **Paying by check**.

### Day to day

- **Refresh status** on the Contracts tab re-reads the document from
  PandaDoc; the event page does the same each time it opens.
- **Open in PandaDoc** / **View in PandaDoc** goes to the document in
  PandaDoc. Only managers see these links: contracts are approved in
  PandaDoc, and coordinators don't approve their own. **Customer View** on
  the Event summary is the customer's personal PandaDoc link: whoever
  opens it *is* the customer as far as PandaDoc is concerned — it marks the
  contract viewed and the page can sign it. That is why it copies rather
  than opens; only send it to the customer.
- A contract can only be signed while it is sent or viewed — not while it
  is a draft or awaiting approval.
- **Contract payments** are tracked on each signed contract: Payment
  pending, Paid (in PandaDoc), Paying by check, First payment received (a
  payment plan with installments still to come), or No PandaDoc payment. The
  event page's Contracts line and the Contracts page show the same note.
  The separate **Payment status** field on the event still comes from GHL.

---

## 5. When something looks wrong

| What you see | What to check |
| --- | --- |
| A website inquiry is in GHL but not under Events | New inquiry → the backfill list at the bottom. **Create draft event** does what the automation should have. To see why it was missed, check Admin → Integration Logs: a "rejected" inquiry webhook row means the automation reached the portal but was turned away; no row at all means the GHL automation never sent it. |
| The event page shows old details | The page shows the saved details first, then checks GHL and PandaDoc in the background (a small "Checking GoHighLevel and PandaDoc for updates…" note at the bottom left) and refreshes itself if anything changed. It checks at most every 2 minutes per event, so a change made in GHL a moment ago can take that long to show. If it still disagrees with GHL, check Admin → Integration Logs for a failed sync. |
| "Too many attempts. Try again in a few minutes." on the sign-in page | Too many wrong passwords for that email (5 in 15 minutes) or from that network, or too many password-reset requests (3 an hour). Wait 15 minutes (an hour for resets) and try again. |
| Coordinator lists are empty or read-only | The portal can't reach GHL right now. Tell a manager; the connection needs attention. |
| A reply from the conversations drawer won't send | The message explains why — a Do Not Disturb channel, or a GHL permission a manager needs to grant. |
| A contract failed to send | The card shows PandaDoc's message. Usually a template problem (a missing pricing table, a recipient role that doesn't match). Fix the template, delete the failed contract, and send again. |
| A contract to a client "failed" but one to a Whitewater address works | PandaDoc is still connected with its test key, which can only send to people inside Whitewater's PandaDoc account. The contract says so. Client contracts will send once the live PandaDoc key is in place; nothing in the contract needs fixing. |
| A client's email or phone was typed wrong | Open **Actions → Edit contact details** on their Opportunities card, or **Edit contact details** under the primary contact on the event page. It saves to the contact in GoHighLevel, and the event stays linked. If another contact already has that email, the portal names them: fix or merge that contact in GoHighLevel first. |
| Saving a contract says an item is no longer in the PandaDoc catalog | Someone removed or replaced that item in PandaDoc. Remove the row and add the current item from the catalog, or add it as a custom row. |
| The catalog or the template's tables won't load in the contract form | The portal can't reach PandaDoc right now. Custom rows still work; try again in a minute, and tell a manager if it persists. |
| The client says their signing link stopped working | The contract was edited after it was sent. Their portal shows the revised one. |
| A room under Room bookings says **Not an event day** | The event's date changed (here or in GHL) and that room didn't move with it, or it was booked for a setup day. Click **Move rooms** to line the rooms up with the event, or leave a setup room where it is. |
| Changing the date says GoHighLevel didn't take it | Nothing was changed. GHL was unreachable or refused the update; try again in a minute, and tell a manager if it keeps happening. |
| The client signed but the rooms are still held | Rooms book at the first payment, not the signature. Rooms added or moved after the payment come back held; clicking **Paying by check** books them (a PandaDoc payment only books rooms once). Open the contract: "Payment pending" means PandaDoc is still waiting on the client's payment (**Refresh status** checks again). If they're paying by check, use **Paying by check**. |
| Follow-up messages still going to someone who called | Use the pause switch on their Opportunities card or event page. |
| A card says **Client waiting** but you answered them | Answers from your own mailbox, or given by phone, never reach GHL. Reply from the conversations drawer or from GHL; after a phone call, pause follow-ups. |
| GHL is sending follow-ups but the card shows no chase badge | The chase workflow in GHL isn't tagging the contact. Tell a manager. |
