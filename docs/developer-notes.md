# Developer Notes — Whitewater Event Ecosystem

_Last updated: 2026-12-30. This is the engineering record for the portal app,
GoHighLevel (GHL), and PandaDoc: how the pieces fit, where data lives, when
syncs fire, what configuration exists, and a changelog. The user-facing
guide is [manual.md](manual.md) — it is rendered inside the app at
`/admin/manual` and must stay free of code paths, env vars, and history.
When a feature ships, update both (section 6 says what to check)._

Related references (kept separate on purpose):

- [manual.md](manual.md) — the coordinator-facing guide rendered in the app.
- [ghl-custom-fields.md](ghl-custom-fields.md) — the authoritative field-by-field
  list of every GHL custom field the app reads/writes, with field ids.
- [roadmap.md](roadmap.md) — planned work.
- [domain-cutover.md](domain-cutover.md) — checklist for moving production
  from the vercel.app URL to `groupsales.whitewater.org` (domain live
  2026-09-20; the remaining boxes are tracked there).

---

## 1. The big picture

Three systems, three jobs:

| System | Job | Owns |
| --- | --- | --- |
| **GoHighLevel** | CRM and system of record | Contacts, opportunities, the Event Sales pipeline, client email/SMS notifications, calendars of record |
| **This portal app** | Working surface for coordinators and clients | Room calendar, event checklists, schedules, uploads, vendor submissions, the client-facing portal pages |
| **PandaDoc** (via the portal) | Proposals/contracts and signatures | The documents themselves; the portal writes their Customer View links into GHL's Proposal Link / Revised Proposal Link |

Two rules keep the integration sane:

1. **GHL is the system of record.** The app mirrors opportunity data into a
   local snapshot and writes changes back; when in doubt, what GHL says wins
   on the next sync.
2. **The app drives GHL, not the other way around** (adopted 2026-07-15).
   Coordinator actions in the app (linking a room, launching a portal) push the
   opportunity through the pipeline. The only GHL→app automation is the
   inquiry webhook that creates the draft event.

### Who uses what

| Person | Where they work | Access |
| --- | --- | --- |
| **Manager** (Austin / managers) | `/admin` — everything, incl. Admin section, user management, reports, dollar values | Supabase login, role `admin` (shown as "Manager") |
| **Coordinator** | `/admin` — daily event work; no Admin section, no dollar values | Supabase login, role `coordinator` |
| **Client** | `/e/<token>` — their event portal | Secure tokenized link, no login |
| **Sales** | GoHighLevel | GHL login |

Roles live in Supabase auth `app_metadata.role` and can only be changed from
Admin → Users (service role), so users can't escalate themselves. Access is
granted, not assumed: an account with no role (or an unknown one, or an
anonymous session) gets no portal access — the login page says so and a
manager assigns a role on Admin → Users, where such accounts show as
**No access**. Supabase's own "Allow new users to sign up" should stay off
(Authentication → Sign In / Providers); users are created from Admin → Users.
Every page, server action and API route checks through
`src/lib/admin/session.ts` (`getStaffUser` / `requireStaffUser`, and
`requireStaffApiUser` for `/api` routes) because the proxy only covers
`/admin` pages; the role rule itself is `src/lib/admin/roles.ts`.

---

## 2. Data and sync reference

### Where data lives

- **Supabase (Postgres)** — events (with a `ghl_snapshot` JSON mirror of the
  opportunity, plus app-only keys such as arrival time, meeting location,
  facilitator, and `eventEndDate` — the last day of a multi-day event,
  which GHL has no field for; and `portal_hidden_cards`, the client portal
  cards a coordinator switched off for the event, and `meal_plan`, the
  planned menu as JSON), checklist sections/templates, schedule, vendors,
  uploads metadata, reservations/rooms, integration logs, portal users.
- **Supabase Storage** — client-uploaded files and archived signed
  contracts (private; coordinators get short-lived signed URLs).
- **Supabase `event_contracts`** — one row per PandaDoc contract: name,
  description, line items, subtotal, app status + raw PandaDoc status,
  document id/link, recipient, sent/viewed/signed timestamps, signed-PDF
  path, `signed_actions_applied_at` (once-only guard for the signed side
  effects), `pay_by_check_at/by` (a coordinator's "Paying by check") and
  `rooms_booked_at` (when the contract's payment booked the rooms).
- **PandaDoc** — the documents themselves and signing; the app reads status
  and the executed PDF back.
- **GHL** — contacts, opportunities, pipeline stages, custom fields (see
  [ghl-custom-fields.md](ghl-custom-fields.md) for the full field map).

### When syncs happen

| Trigger | Direction | What moves |
| --- | --- | --- |
| Inquiry webhook | GHL → app | `POST /api/ghl/opportunities/inquiry` with `ghl_opportunity_id` (custom data read at the top level or nested under `customData`; location defaults to config; contact/event details read via `GET /opportunities/{id}` when not in the delivery; an empty opportunity id is resolved from `ghl_contact_id` via `GET /opportunities/search?contact_id=` → newest open) → draft event; app writes event id back. Rejected deliveries (bad secret, bad payload, failure) log `inquiry_webhook_rejected` |
| Phone inquiry | app → GHL | Contact upsert (`/contacts/upsert`, no tags: upsert would replace an existing contact's tag list), then tag `inquiry-phone` added with `POST /contacts/{id}/tags` (failure logged as `phone_inquiry_tag`, inquiry continues), opportunity create (`POST /opportunities`, New Inquiry stage, form custom fields, `assignedTo`), contact note; then the draft event is created locally and its id written back. `events.inquiry_source` / `events.expedited` record the path |
| Inquiry backfill | GHL → app | `GET /opportunities/{id}` → same draft-event creator as the webhook (`inquiry_event_backfill` log) |
| Admin event page load | GHL → app | Opportunity snapshot refresh (name, date, coordinator, links, counts, value). A Date of Interest that differs from the stored one shifts `eventEndDate` by the same number of days (`shiftedEventEnd`) and logs `event_date_changed_in_ghl` (not on the first fill of an empty date); the event's reservations are not moved — the Room bookings section flags them as off the event's days |
| Event dates dialog ("Save dates" / "Save rooms") | app → GHL | `changeEventDatesAction` → `changeEventDates` (`src/lib/admin/event-dates.ts`). A changed first day is written to the Date of Interest (`writeOpportunityEventDate`: field by key `opportunity.date_of_interest`, else `GHL_DATE_OF_INTEREST_FIELD_ID`; `PUT /opportunities/{id}` then `GET` to confirm GHL kept it; `opportunity_event_date_write_back` log). A failed write stops the whole change. Then the snapshot takes `eventDate`/`eventEndDate` and the room decisions run: releases first, then moves one at a time in `orderRoomMoves` order via `moveEventReservation`, then rooms the dialog adds (`newRooms`: day + venue "HH:mm" times → `venueInstant`, inserted held via `addEventReservation`). Conflicts are reported, not forced. One `event_dates_change` log row per save. Moved rooms fire no planning-stage trigger; added rooms fire it only when the event had no rooms before |
| Event summary save | app → GHL | Guest/pass/bin counts, Value |
| Facilitator save (admin or client portal) | app → GHL | Facilitator name/email/phone custom fields + contact upsert with no tags, then the `facilitator` tag added with `POST /contacts/{id}/tags` (one-way; GHL never writes back). "Same as current contact" saves instead read the primary GHL contact and skip the upsert |
| Conversations drawer open | GHL → app | Contact's conversations + message history, read live (never stored); threaded email rows are expanded one email at a time (`/conversations/messages/email/{id}`) so client replies show |
| Conversations drawer reply | app → GHL | Email/SMS sent via the GHL Conversations API. An email is the formatting editor's HTML (`EmailEditor`), cleaned by `sanitizeEmailHtml` in the route and again in `sendConversationMessage`, bare URLs linked (`linkifyHtml`), wrapped in `wrapEmailBody`; an SMS is plain text. Threads into the same GHL conversation (needs the write-conversations scope). An email's From is the signed-in person (`emailFrom`, §5 Email sender). Emails end with GHL's `{{user.email_signature}}` tag, which GHL fills with the contact's assigned user's signature, unless the coordinator unticks it (§5 Email signatures) |
| Conversations drawer snippet menu | GHL → app | Location snippets (`/locations/{id}/templates`), read live and cached 5 min per server process (never stored). Each snippet carries `body` (plain text, for SMS and the menu preview) and, for an email snippet, `html` (`sanitizeEmailHtml` of GHL's HTML). Merge tags are rendered by the app before the snippet is inserted, into `html` with values HTML-escaped (`src/lib/ghl/snippet-merge-tags.ts`, route `/api/ghl/contacts/[contactId]/message-templates?eventId=`): GHL would fill `user.*` with the contact's assigned user rather than the sender and has no opportunity context on API sends. `contact.*` from the GHL contact, `user.*` from the signed-in user's GHL match (falling back to the event's coordinator), and `opportunity.assigned_to` / `groupevent_name` / `event_date` / `portal_link` / `proposal_link` from the event's stored snapshot + `client_portal_url` (a path, prefixed with `PORTAL_BASE_URL`) — no extra GHL call, except that a snapshot with no proposal link first runs `syncProposalLinksFromContracts` (works it out from the event's contracts and writes it to GHL). No GHL re-sync fallback: every proposal comes from the portal. The same response carries `signer` (the contact's assigned user's name, and whether that's the signed-in user) for the drawer's signature checkbox |
| Follow-ups pause / resume | app → GHL | `follow-ups-paused` tag added to / removed from the contact (`POST`/`DELETE /contacts/{id}/tags`) plus a GHL note; the pause row lives in `follow_up_pauses` (who, when, why, how it ended). Lifted automatically on contract signature (Booked) and by the dashboard's reconcile pass when GHL shows the opportunity Booked/Lost/won/lost |
| Notes drawer open | GHL → app | Contact's GHL notes, read live (never stored); count shown as a badge on the notepad button |
| Notes drawer add | app → GHL | Note written to the GHL contact, attributed to the matching GHL user by email |
| Tasks drawer open | GHL → app | Contact's GHL tasks, read live (never stored); open-task count badges the tasks button |
| Opportunities pipeline view | local only | No GHL calls per card. Note/task badge counts come from `ghl_contact_badges`, written only when a notes/tasks drawer loads (so they can lag notes/tasks added straight in GHL — there is deliberately no background sweep). **New reply** flags come from `ghl_contact_replies` for every stage (red dot on stage tabs, badge + dot on cards). The cards' **status badges** (`buildOpportunityBadges`, `src/lib/admin/opportunity-badges.ts`) are built server-side for the stage on screen from the opportunity search (`lastStageChangeAt`, the embedded `contact.tags`), the portal event (`inquiry_source`, `expedited`, `ghl_snapshot.eventEndDate` via `getEventFlagsByOpportunityIds`), `follow_up_pauses`, and `ghl_conversation_activity` (next row) |
| Opportunities card "Move to…" | app → GHL | `POST /api/ghl/opportunities/{id}/stage` → `moveOpportunityStage` (`opportunity-sync.ts`): checks the stage is in `fetchConfiguredPipeline`, then `PUT /opportunities/{id}` with `{pipelineId, pipelineStageId}`. Status stays open (Lost is a board stage, not GHL's lost status, or the card would leave the board). Any stage is allowed; the menu shows `stageMoveNotice` (`src/lib/ghl/stage-move.ts`) for Proposal Sent (starts the Step 4 chase), Booked (no rooms booked) and Lost. A move to Lost writes a contact note with the optional reason (`lostNoteBody`, attributed via `ghlUserIdForEmail`); a failed note doesn't undo the move. One `opportunity_stage_move` log row per move (previous stage, stage, by, reason). The board moves the card between tabs as soon as the PUT succeeds and holds it there while GHL's search still reports the old stage |
| Festival / blackout dates (Events Calendar, Room Calendar) | local only | `calendar_dates` (migration `20261208110000_calendar_dates`): title, `kind` (`blackout` / `notice`), `start_date`–`end_date` (venue days, inclusive), notes, `created_by` (email). No GHL record and no opportunity. Read by `listCalendarDates` (`src/lib/admin/calendar-dates.ts`, overlap query; never throws, `available: false` when the table is missing); written by the server actions in `src/app/admin/assignments/actions.ts` (any staff; input checked by `parseCalendarDateInput` in `src/lib/admin/calendar-date-rules.ts`, max 62 days). The Room Calendar reads them through `GET /api/calendar/calendar-dates?from=&to=` |
| Coordinator colors (Opportunities, Events Calendar) | local only | `getCoordinatorColors` (`src/lib/admin/coordinator-colors.ts`) reads `coordinator_colors` (GHL user id → color) and hands out colors to ids that have none, in the order passed (GHL `role: "user"` coordinators first, then other assignees): the first unused `COORDINATOR_PALETTE` color, then generated golden-angle hues (`pickCoordinatorColor`, `src/lib/admin/coordinator-color-rules.ts`). A unique index on `lower(color)` stops two page views giving out the same color at once; a 23505 re-reads and picks again. If the table can't be read or written, colors are worked out for that page only. The palette's first ten are the calendar's old index order, so existing calendar colors held on first seed. The calendar matches assignment names to GHL users by name; a name GHL doesn't know gets a spare color for that page only |
| Conversation activity (Opportunities view) | GHL → app | `syncConversationActivity` runs beside the pipeline reads: `GET /conversations/search?sortBy=last_message_date&sort=desc&limit=100`, paged with `startAfterDate` = the last entry's `sort[0]`, until an entry at or below the table's newest `last_message_at` (≤3 pages; ≤10 when the table is empty). Per contact, `nextActivity` (`src/lib/ghl/conversation-activity-rules.ts`) settles who wrote last from `lastMessageDirection` / `lastOutboundMessageAction` / `lastManualMessageDate`, or sets `needs_check` when an automated message followed a new person's message (the list can't say whose it was). After the response (`after()`), up to 12 unsettled board contacts, on-screen stage first, get a history look-up (`checkConversationActivity`): `GET /conversations/{id}/messages?limit=100` → newest person-written row (`readMessageHistory`: email/SMS/call/chat types whose `source` isn't workflow/bulk/campaign), preceded by `GET /conversations/search?contactId=` for contacts with no row. A look-up writes only if the row's `updated_at` hasn't changed. Nothing goes to integration_logs; failures go to the server log and the badges lag a view |
| Client replies | GHL → app | GHL workflow (Customer Replied → Webhook, §5) posts `ghl_contact_id` to `POST /api/ghl/replies` → `ghl_contact_replies.last_inbound_at`. Loading the contact's conversations drawer (or replying from it) stamps `seen_at` with the time the messages were read (never moving it backwards), so a reply that lands during the load stays flagged; the card clears its flag only once the drawer has loaded |
| Contracts tab "Save and re-send" (Edit) | app → PandaDoc | Document moved to draft, updated (name, tokens, pricing table), sent again; row gets `revision`+1, `revised_at/by`; `contract_update` log |
| Contracts tab "Create and send" | app → PandaDoc | Document created from the template (tokens + one pricing table per tax treatment from the line items, option ticks included), waited to draft, sent silently (or emailed) |
| Contract form opens / template changes | PandaDoc → app | Template details (pricing tables, headings, option and starter rows) and the product catalog, both read live and cached 5 min per server process (never stored). On save the server re-reads the catalog to set catalog rows' names and prices |
| Admin event page / Contracts tab load | PandaDoc → app | Open contracts and signed ones in `document.waiting_pay` re-read from PandaDoc (status, total); signed side effects run if newly completed, the rooms step if newly `document.paid` |
| Portal "Review and sign" | app → PandaDoc | Embedded-signing session minted for the recipient (1-hour link) |
| Portal signer completion | PandaDoc → app | `POST /api/portal/<token>/contracts/<id>` `{action:"complete"}` re-reads the document and runs the signed actions (GHL Booked, PDF archived; rooms booked only if it's already paid) |
| Contracts tab "Paying by check" | app | `setContractPayingByCheckAction` → `markContractPayingByCheck` sets `pay_by_check_at/by` on a signed, unpaid contract and runs the rooms step now; "Not paying by check" clears them (`contract_pay_by_check_cleared` log) and leaves the rooms alone |
| Contract rejected in PandaDoc's approval step | PandaDoc → app | On any sync, `document.rejected` maps to app status `rejected`; the approver and their note are read from `approval_execution.steps[].reject_user` / `reject_message` (`readApprovalRejection`, `src/lib/contracts/shared.ts`) into `event_contracts.review_notes` / `rejected_by`, with `rejected_at` stamped on first sight. The event's coordinator (snapshot planner email) is emailed once per rejection via Mailgun (`notifyContractRejected`, `src/lib/email/notify-contract-rejected.ts`; `rejection_notified_at`, logs `contract_rejected` + `contract_rejected_email`). Leaving `rejected` (edit + re-send, or a resubmit inside PandaDoc) clears all four columns |
| PandaDoc webhook | PandaDoc → app | `POST /api/pandadoc/webhook?signature=…` (HMAC-SHA256 with `PANDADOC_WEBHOOK_KEY`); each document in the delivery is re-read and synced — needs a public URL. Answers 500 when a document failed to process so PandaDoc redelivers |
| Signed-step retries | app → GHL / storage | Signed contracts with steps left in `signed_actions_pending`, never started, with no PDF on file, or paid with rooms not yet booked are retried on their own: event page load (after the response), the Contracts page sweep and Refresh statuses, 2+ minutes apart, at most 10 automatic runs (`signed_actions_attempts`); the webhook and Refresh status always retry |
| Contract synced (any refresh: create, page load, webhook, portal signing) | app → GHL | `syncProposalLinksFromContracts` (`src/lib/admin/contracts.ts`), called at the end of `syncContractFromPandaDoc`: `proposalLinksFor` (`src/lib/contracts/proposal-links.ts`) picks, from the event's contracts with a `pandadoc_shared_link` whose status is sent, viewed or completed (not voided/declined, and not a draft mid-edit, whose old link no longer works), the oldest → **Proposal Link** and the newest other → **Revised Proposal Link** (null blanks the field, but only a link that belongs to one of the event's contracts: a legacy link from GHL's PandaDoc integration stays until a portal proposal replaces it). Compared with `ghl_snapshot.links.proposal` / `revisedProposal` first, so unchanged links cost one DB read and no GHL call. Otherwise `writeProposalLinksToOpportunity` (`opportunity-sync.ts`) resolves both fields by key (`opportunity.proposal_link`, `opportunity.revised_proposal_link`) and PUTs whichever exist; a missing field is skipped with a warning (`opportunity_proposal_links_write_back`). The snapshot is updated only after a successful PUT, so a failure retries on the next sync, except when GHL says the opportunity doesn't exist (404 `OPPORTUNITY_NOT_FOUND`): that logs one warning and stores the id as `ghl_snapshot.missingOpportunityId`, and later syncs skip the write until the event points at another opportunity or a GHL sync reads this one again. The log records each field as `set`/`cleared`, never the URL (Customer View links open the document without a sign-in). The admin event page also runs it after its GHL + contract refreshes: the GHL refresh can write an older link back into the snapshot, and signed contracts aren't re-synced on page load, so this is what retries a failed write for them. The event-page GHL sync reads both fields back; Revised Proposal Link is left as stored while the field doesn't exist in GHL |
| Contract signed | app → GHL | Opportunity moved to the Booked stage (`opportunity_move_to_booked`) |
| Conversations send with a "Proposal" snippet | app → GHL | Opportunity moved to Proposal Sent, forward only (`opportunity_move_to_proposal_sent`) |
| Tasks drawer create / check off | app → GHL | Task created on the GHL contact (due date required by GHL, assignee defaults to the signed-in coordinator's GHL user) or completion toggled |
| Coordinator reassign / coordinator pick | app → GHL | Opportunity `assignedTo`, then the contact's `assignedTo` (`PUT /contacts/{id}`) so the contact owner in GHL matches; logged as `opportunity_assign_coordinator` and `contact_assign_coordinator`. From the Opportunities board's coordinator tab, `POST /api/ghl/opportunities/[opportunityId]/coordinator` → `assignCoordinatorToOpportunity`: with a portal event for the opportunity it is `assignOpportunityCoordinator` (email included); without one it writes the opportunity and contact only, logged with no portal event id and no email |
| Edit contact details | app → GHL | `firstName`, `lastName`, `email`, `phone` on the contact (`PUT /contacts/{id}`, `updateGhlContactDetails`), from `POST /api/ghl/contacts/[contactId]/details` (GET reads the current values for the form). Any staff login. An empty email or phone is left out of the PUT, so it is never cleared. Logged as `contact_update` with the changed fields. The event page picks the change up on its next load (its GHL sync refreshes the snapshot contact) |
| Reservation linked to event | app → GHL | Opportunity moved to Planning stage, forward only: `moveOpportunityToPlanning` reads the opportunity's current stage and leaves one already at Planning or later (Proposal Sent, Booked, Lost) where it is, logging that it did. If the stage can't be read, it moves as before |
| Portal launch | app → GHL | Portal Link field |
| Event delete | app → GHL | Blanks Event Planning App ID + Portal Link |

**Degrade rules:** every GHL call fails quietly (logged, never blocking the
coordinator's primary action) *except* coordinator reassignment and an event
date change, which surface the error because a silent failure would revert on
the next sync. All exchanges
land in **integration_logs** (`GHL_TO_PORTAL` / `PORTAL_TO_GHL`) — that page
is the first stop when "something didn't sync."

**Outbound calls** all go through `vendorFetch` (`src/lib/http/vendor-fetch.ts`;
GHL via `ghlFetch` in `src/lib/ghl/client.ts`): every request has a timeout
(GHL 15 s, PandaDoc 20 s / 60 s for PDFs, Salesforce 30–60 s, Mailgun 15 s), so
a hung vendor fails fast instead of holding a page until the platform kills
it. GET/PUT/DELETE retry up to twice on 429/502/503/504, honouring
`Retry-After` up to 5 s; POSTs never retry (they create notes, messages,
documents). A timeout surfaces as "GHL did not respond within 15s".

### Coordinator Steps

The steps tab stores nothing but hand ticks. `loadCoordinatorSteps` reads,
on every load and after the same `syncEventFromGhl` + `syncEventContracts`
refresh the event page does:

| Input | Source |
| --- | --- |
| Coordinator, guest count, arrival time, meeting location, facilitator, launched, expedited, inquiry source, created time | the event row and its GHL snapshot |
| Rooms | `reservations` for the event (held or booked) |
| Contract steps | `event_contracts` status / `pandadoc_status` / `pay_by_check_at` |
| Checklist, schedule | `event_checklist_sections`, `event_schedule_items` (at least one row) |
| Submissions waiting | client uploads and vendors flagged needs review, `facilitatorStatus = needs_review`, checklist sections `ready_for_review` |
| Deal stage | `GET /opportunities/{id}` (stage id + `status`) against the configured pipeline's stage names; `won` counts as Booked |
| Staff wrote by hand | `ghl_conversation_activity.last_human_direction = outbound` for the contact (only as fresh as the last Opportunities page load) |
| Snippets sent | `integration_logs` rows of type `conversation_message_send`, `coordinator_intro_tag`, `opportunity_move_to_proposal_sent` (status success) whose `portal_event_id` is the event, or with no event id and `details.ghl_opportunity_id` equal to the event's opportunity (a drawer opened from an Opportunities card) |
| Hand ticks | `event_step_marks` (event, step key, `done` / `na`, who, when) |

Each source fails soft: a failed read leaves its steps open. Snippet
matching is by name ("EC Welcome", "Proposal", "3 Weeks Before",
"Post-Event"), like the chase tag and the Proposal Sent move, so renaming
those snippets in GHL breaks the automatic tick (Mark done still works).
Stage names are matched the same way ("New Inquiry", "Contacted",
"Planning", "Proposal Sent", "Booked", "Lost").

Deadlines reuse existing rules: the welcome is overdue after
`WELCOME_WITHIN_HOURS` (24, the cards' Not contacted window, website
inquiries only); contract signed 21 days and first payment 14 days before
the event, 3 and 1 when expedited (`contractDeadlineState`); the 3-week
reminder 21 days before (none when expedited); the post-event follow-up the
day after the last day. A data-done step ignores any tick; the review step
and the automatic reminders can't be ticked.

### Salesforce migration (staging)

**Companies directory with GHL inquiries (2026-12-08, plan D3).** The
Companies page reads the `company_directory` view (migration
`20261208100000_company_directory_ghl`): every Salesforce account
(`sf_company_directory`, source `salesforce`, id = `sf_id`) plus every
company known only from GHL inquiries (source `ghl`, id = `ghl:<name key>`).
Inquiries come from the `company_ghl_inquiries` view: portal events with a
`ghl_opportunity_id` and a `ghl_snapshot.companyName`, keyed by the SQL
function `company_name_key` (lowercase, `&` → and, periods and apostrophes
dropped, other punctuation → space, leading "the" and trailing legal words
such as Inc/LLC/Corp/Co dropped). Inquiries whose key matches a Salesforce
account are added to that account's counts and listed on its page; several
Salesforce accounts with one key all show them. GHL "booked" = the event has
an `event_contracts` row with status `completed`. `companyNameKey`
(`src/lib/admin/company-name.ts`, tests in `tests/admin/company-name.test.mjs`)
is the same rule in TypeScript: change both together. The company reaches the
snapshot from `storeInquiryCompany` (`src/lib/ghl/event-sync.ts`, called by
the inquiry webhook; it writes only `companyName`, so the event-id
write-back's retry status is untouched) and from every full event sync.
Existing events: `scripts/backfill-inquiry-companies.ts`. Before the
migration is applied, `listCompanies` / `getCompanyDetail` fall back to the
Salesforce-only view.

**Company merges and email domains (2026-12-16).** Migration
`20261216100000_company_merges_and_domains` redefines `company_ghl_inquiries`
and `company_directory`. `company_merges` (`from_key` → `into_key`, plus
`merged_by`) maps a GHL-only company's name key onto another company's key;
an inquiry whose typed key (`entered_key`) is a `from_key` gets `name_key` =
`into_key` (`matched_by = 'merge'`), so future inquiries typed the same way
follow. Merging re-points rows that pointed at the merged key (no chains);
undo deletes the row. Salesforce keys are never `from_key` (checked in
`mergeCompany`, `src/lib/admin/company-merges.ts`). An inquiry with no
company name takes the key most people at its email domain have
(`business_email_domain`: lowercased part after `@`, null for personal mail
and whitewater.org/usnwc.org), counting named GHL inquiries and Salesforce
contacts (account name key, merges applied), only when that key has more
than half the votes (`matched_by = 'domain'`); otherwise it isn't listed.
Named inquiries never move by domain. `company_email_domains` (people per
key per domain) feeds the company page's **Possibly the same company**
suggestions (`loadDomainMatches`): on a GHL-only page every other key at a
shared domain, on a Salesforce page only GHL-only keys. The GHL company's
display name prefers names typed as its own key over merged-in aliases.
UI: `src/components/admin/company-merge.tsx`, actions in
`src/app/admin/companies/actions.ts` (managers only).

**Booked events import (2026-12-04).** `importSalesforceBookedEvents`
(`src/lib/salesforce/event-import-run.ts`; rules in `event-import.ts`)
turns each won `sf_opportunities` row with `event_date` ≥ today (venue day)
into a draft event: `inquiry_source = 'salesforce'`, `sf_opportunity_id`
(unique when set), no `ghl_opportunity_id`/`ghl_contact_id`. The snapshot
gets `eventName` (Salesforce name without its leading date), `eventType`,
`eventDate`, `eventEndDate` (only when `Rental_End__c` ends on a later
venue day), `numberOfGuests`, `value` (amount > 0), `contact` (from
`sf_contacts`), `planner` (the GHL user whose name equals the Salesforce
owner; none → unassigned) and `salesforce` (`SalesforceEventInfo`: owner,
account, stage, won, `Facility_Rental__c`, `Adventures__c`, rental
start/end, non-deleted PandaDoc documents). A re-run inserts new ones and
replaces only `ghl_snapshot.salesforce` on events already imported,
including ones whose opportunity is no longer won; events with a
`ghl_opportunity_id` are skipped. One `integration_logs` row per run
(`SALESFORCE_TO_PORTAL`, `salesforce_event_import`). Triggered by the
managers-only **Pull and import** on `/admin/system/sf-migration`
(`importSalesforceEventsAction`: incremental pulls of accounts, contacts,
opportunities, documents, then the import; `maxDuration = 300`).
`syncEventFromGhl` and the launch's GHL writes already skip events with no
opportunity. Steps: `CoordinatorStepsInput.salesforce` (`salesforceContractState`
over the documents: signed = completed/paid/waiting_pay, paid = paid) marks
welcome and the three proposal steps done, and contract signed / first
payment only when the documents say so.

**Rooms (2026-12-09).** The `rooms` list matches Salesforce's
`Facility_Rental__c` picklist (26 active values) plus Jack's Garage
(migration `20261209100000_rooms_match_salesforce`: six renames in place,
twelve inserts, North Conference / Yurt / Day Passes / Room A + B set
`is_active = false`). Combined spaces (Entire Conference Center, BD - 1/2/3
Tents) are rooms of their own, so booking one doesn't block its parts.
On **insert only**, the import books the event's facilities:
`planSalesforceRooms` (`event-import.ts`) splits the multi-select on `;`,
matches active room names case/space-insensitively (`FACILITY_ALIASES`:
"The Wharf" → Wharf) and needs valid `Rental_Start__c`/`Rental_End__c`;
each room goes through `addEventReservation` with `status: "booked"`. A
taken slot counts in `roomConflicts` (event, room and holder listed in the
log's `roomConflictEvents`); unmatched names go to `unknownFacilities`. On
2026-12-09, 23 of 81 booked-ahead events had a facility and rental times.
A re-run never touches an existing event's reservations.

**Imported events on the Events Calendar (2026-12-09).** The calendars
read `reservations`, and the import books rooms only for events with a
facility and rental times (see Rooms above), so
`listSalesforceCalendarEvents` (`src/lib/admin/salesforce-calendar.ts`)
reads `inquiry_source = 'salesforce'` events whose snapshot dates overlap
the range and drops any with a reservation (`reservations.event_id`); the
reservation shows instead once rooms are booked. Rules in
`src/lib/salesforce/calendar-events.ts` (`salesforceCalendarEvent`: needs
`salesforce.won` and an `eventDate`; rental times only when
`rentalStart` falls on the event's venue day, about a third of them;
`salesforceEventsByDay` spreads multi-day events). Month grid: a chip per
day in the `planner`'s color with "Salesforce" for the room and a pop-up
with rental time and facility (`EventDaySummary.salesforce`); Columns: a
grey `SalesforceEventCard`. Both go through `assignmentsVisibleTo`, the
coordinator legend and its counts. Fails soft to none (filters on
`inquiry_source`, so it runs before the migration too). The Room Calendar
stays reservations only. **Contracts tab:** `isSalesforceOnlyEvent`
(`sfOpportunityId` and no `ghlOpportunityId`) hides it in `EventTabs`
(each event page passes `event`); the Contracts page shows an empty state
and `createEventContract` refuses, since a PandaDoc contract needs the
GHL contact. Tests: `tests/salesforce/calendar-events.test.mjs`.

The sales team is migrating from Salesforce to GHL. The app is the
**middleman**: records are pulled read-only from Salesforce into staging
tables, reviewed/mapped there, then (contacts only, so far) pushed to GHL —
never Salesforce → GHL directly. One-way sync; Salesforce stays the source
of truth until cutover. The staging tables are also the app's permanent
archive of pre-GHL booking history — Salesforce goes away at cutover, these
tables don't.

- **Pull:** `npx tsx --env-file=.env.local scripts/sf-pull.ts` (incremental,
  each object resumes from its own watermark; `--full` re-pulls everything,
  `--only=contacts|accounts|opportunities|documents` limits the run). Unchanged
  records are hash-skipped, so re-runs are cheap. Runs are logged in
  `sf_pull_runs` (one row per object per run). Shared engine:
  `src/lib/salesforce/pull-engine.ts`.
- **Scope:** `sf_contacts` (Contacts, `Account.Name`/`Owner.Name` flattened
  in), `sf_accounts` (Accounts incl. `Type` and the
  `Number_of_Booked_Opportunities__c` / `Last_Booking_Date__c` roll-up
  snapshots — recompute live values from `sf_opportunities` instead of
  trusting these), and `sf_opportunities` (Opportunities incl. stage,
  amount, `Date__c` "Date of Event", head count, primary `ContactId`; the
  event-detail custom fields — rentals, adventures, catering totals — ride
  along in `raw`), and `sf_pandadoc_documents` (the PandaDoc managed
  package's `pandadoc__PandaDocDocument__c`: one row per document with its
  Opportunity, PandaDoc UUID, status string, template name, and the
  total / sent / completed dates lifted from the package's stored webhook
  JSON). That JSON is **deliberately dropped** after parsing — it embeds
  each recipient's tokenized `shared_link`, which opens the document
  without a login. Rows flagged `pandadoc__Is_Deleted__c` are staged but
  never linked (dead in PandaDoc). Auth is the client-credentials flow
  against the "Contact Export" External Client App (read-only run-as user).
- **Contract links:** the company detail timeline links each archived
  opportunity to its documents via `pandaDocDocumentUrl(uuid)` —
  `app.pandadoc.com`, so the viewer needs a seat in Whitewater's PandaDoc
  workspace. Nothing is fetched from PandaDoc; the UUIDs outlive the
  Salesforce cutover as long as the PandaDoc workspace does.
- **Push to GHL:** not built yet — `sf_contacts.push_status` tracks each
  contact through `staged → approved/excluded → pushed`. Accounts and
  opportunities are **not** planned for wholesale push: GHL has no real
  account object and no roll-up fields, so company/booking history stays
  in-app (Salesforce also has duplicate accounts — e.g. three "Wells
  Fargo" rows — so any push would need account-level dedupe first).
- **Review screen:** `/admin/system/sf-migration` (admin-only) — pulls,
  search/status/dupe filters, per-contact approve/exclude, and a preview of
  the exact GHL payload (`src/lib/salesforce/ghl-mapping.ts` is the single
  source of truth for the field mapping).

### Email

The app sends **only staff emails** (password resets, coordinator-assignment
notices, contract approval requests and rejections), via Mailgun (`mg.whitewater.org`). All
client-facing email/SMS is GHL's job; emails from the conversations drawer
carry the assigned coordinator's GHL signature (§5 Email signatures).

---

## 3. PandaDoc internals

**Proposals are contracts:** the team uses the words for the same document,
and since 2026-09-29 every one is created in the portal (GHL's own PandaDoc
integration is no longer used). The portal writes their Customer View links
to GHL (`syncProposalLinksFromContracts`, below and §2).

**Contracts** are the app's own PandaDoc integration (manual Steps 4b and 6):

- **Account/API:** needs a PandaDoc plan with API access and an API key in
  `PANDADOC_API_KEY`. A sandbox key works against the same host for testing.
- **Template:** build a "Contract" template in PandaDoc with one recipient
  role for the client (any role containing "client"/"customer"/"signer" is
  picked, else the first), a **pricing table** (the first one receives the
  app's line items), and whichever tokens you want filled: `event.name`,
  `event.type`, `event.date` (the whole span for a multi-day event, like
  `Date__c`), `event.start_date`, `event.end_date`, `event.arrival_time`, `event.meeting_location`,
  `event.num_attendees`, `event.activity_passes`, `event.parking_passes`,
  `event.storage_bins`, `contact.name/email/phone`,
  `coordinator.name/email/phone` (also sent as `planner.*` for older templates),
  `facilitator.name/email/phone`,
  `contract.name`, `contract.description`, `contract.subtotal`. Set its id as
  `PANDADOC_TEMPLATE_ID` for the default; coordinators can pick any template.
- **Whitewater's existing templates** (EA Group, Group w/ Catering, Final
  Payment, the wedding ones, …) were built for PandaDoc's Salesforce
  integration: two roles (*Client* and *Event Coordinator*), pricing tables
  named `PricingTable1`/`PricingTable2`, and tokens named `Client.FirstName`,
  `Client.LastName`, `Client.Email`, `Client.Phone`, `Account.Name`,
  `Date__c`. The app fills those names too, so they work unchanged.
  `Account.Name` is the client's company: the opportunity's
  Company/Organization Name field (`BurRW64PbpWhzSd8M3To`), else the GHL
  contact's company, else the Salesforce account on an imported event.
  The event sync stores it as `ghl_snapshot.companyName`. Only the Client role is
  assigned; PandaDoc gives that recipient every signature field.
- **Pricing tables (one per tax treatment).** The templates hold several
  pricing tables and the table a row sits in decides its tax: the "Food &
  Beverage Items" table carries a Catering Service Fee (22%) and a Food &
  Beverage Tax (9.25%) set on the table in the template; "Item" is untaxed;
  Santee's accommodation and fees tables carry their own rates. The details
  API only reports the combined amount as `tax` (the breakdown shows in the
  PDF), and nothing about tax is readable from an empty template — so the
  app never computes tax. It files each row under a table and PandaDoc
  applies that table's settings. Tables are addressed by their internal
  `name`, which says nothing about purpose (Food & Beverage is
  `Pricing Table 1`, `PricingTable2` or `PricingTable1` depending on the
  template, and `PricingTable2` is the options table on the EA templates),
  so the form labels each table with its **heading** — the `header` of the
  Name column in template details. A heading can't be set through the API
  (an undocumented `columns` property is ignored); a titled **section**
  prints as a sub-heading inside the table, which is where the event-day
  line goes, one section per day.
- **Rows.** Each line item carries `table`, `table_heading`, `section`,
  `catalog_item_id`, `sku`, `optional`, `selected` in
  `event_contracts.line_items` (rows saved before this have none and go in
  the first priced table). `pricing_tables` is sent with `data_merge: false`
  and PandaDoc's standard lowercase keys (`name`, `description`, `price`,
  `qty`, `sku`): that works on every table, including Final Payment's
  renamed merge columns, whereas `data_merge: true` is rejected by some
  tables whose details report `data_merge_enabled: true` (EA Group w/
  Catering's options table). Rows sent for a table **replace** the rows
  saved in the template; a table that isn't sent keeps them. So the form
  loads the template's starter rows as editable custom rows, and a table
  left without rows is sent with an empty section to clear it (on create:
  priced tables that had starter rows; on edit: tables that held rows at
  the last save).
- **Options tables.** A table whose Price column is hidden is a menu of
  optional `$0` rows (the EA education programs). The form lists the
  template's options as checkboxes; all of them are sent back with
  `optional: true` and `optional_selected` for the tick. Unticked options
  are excluded from subtotals, the client portal's item list, and the
  line-item count in the integration log.
- **Product catalog.** `GET /public/v2/product-catalog/items/search`
  (the only v2 call; `pandaDocRequest` swaps the base URL's `/v1`), paged
  100 at a time and cached 5 minutes per server process, like the template
  list and template details. PandaDoc is the price list: catalog rows are
  read-only in the form, and on every create/edit the server re-reads the
  catalog and overwrites the row's name, SKU and price from it, whatever
  the browser sent. A catalog item deleted in PandaDoc fails the save with
  a message naming the row. Custom rows keep the coordinator's price.
  Catalog items have no tax data and no table affinity — coordinators
  place them, as they do in PandaDoc — but the form warns when an item
  from a catering category (numbered categories, "Catering", "Hot Drinks")
  sits outside a Food & Beverage table while the template has one.
- **Sandbox vs production key.** The sandbox key is issued inside the real
  workspace: it reads the real templates, catalog and documents, and what it
  creates lands there with a `[DEV]` prefix. It is capped at 10 requests a
  minute for every endpoint, which a create can brush against when the
  caches are cold (template details + up to three catalog pages + create +
  status polls + send + details). Production keys need PandaDoc's approval.
- **Editing:** move-to-draft → update → send, all on the same document id
  (see the manual, Step 4b). PandaDoc refuses to update anything not in draft, and
  refuses a move-to-draft on a draft, which the app handles.
- **Sandbox limits:** sandbox documents get a `[DEV]` name prefix and can
  only be *sent* to workspace members' addresses ("not allowed to send
  documents outside of your organization"), so test with a recipient like
  a whitewater.org member or austin@bellaworksweb.com. Silent send means no
  email goes out either way.
- **Signing:** silent send + embedded signing in the portal. Staff links go
  to the PandaDoc app; clients never leave the portal. Sessions can only be
  minted while the document is *sent*/*viewed* — not draft, not waiting
  approval.
- **Status back to the app:** three paths funnel through one sync
  (`src/lib/admin/contracts.ts` → `syncContractFromPandaDoc`): page-load
  refresh, portal signer completion, and the webhook.
- **Signed side effects** (`applySignedContractActions`): four independent
  steps — `reservations` (rooms booked), `ghl_stage` (opportunity → Booked),
  `follow_ups` (pause lifted), `signed_pdf` (executed PDF archived). The
  signature runs all but `reservations`: the rooms wait for the contract's
  first payment (`contractPaymentReceived` — PandaDoc `document.paid`, or
  `pay_by_check_at` set by a coordinator), then that step runs once per
  contract and stamps `rooms_booked_at`; a failed try keeps it due while
  the contract is paid (`signedContractStepsToRun`). A run
  first takes a lease (`signed_actions_running_until`, set only while empty
  or expired, 5 minutes, cleared when the run ends), so the webhook, the
  signer and a page load can't run the same steps at once; the steps are then
  decided from the freshly claimed row and recorded as pending before any
  runs. Steps that fail go into
  `signed_actions_pending` and only those re-run later
  (`retryPendingSignedContracts`) — a finished step never repeats, so rooms a
  coordinator changes after payment aren't re-booked. A signed contract with
  no PDF on file always counts as having the PDF step left
  (`signedContractStepsToRun`), which also catches contracts signed before
  steps were tracked. A "skipped" outcome
  (no linked opportunity, stage env var unset) counts as finished. The event's
  Contracts tab lists pending steps as **Still to do**; every run logs
  `contract_signed` (first), `contract_paid` (the rooms step's first try
  after payment or "Paying by check"), or `contract_signed_retry`.
- **Webhook:** register `https://<app>/api/pandadoc/webhook` in PandaDoc for
  *document_state_changed* and *recipient_completed*, and put the shared key
  in `PANDADOC_WEBHOOK_KEY`. *document_state_changed* is also how a
  payment (`waiting_pay` → `paid`) arrives quickly; without the webhook the
  page-load syncs of `waiting_pay` contracts catch it on the next event or
  Contracts page view.
- **PandaDoc payments:** the standard templates have a payment step, so
  after the client signs, PandaDoc's signer moves on to "pay" and the
  document sits in `document.waiting_pay` until paid (`document.paid`). The
  app treats *waiting_pay* as **Signed** (GHL Booked, PDF archived) and
  `document.paid` as the payment that books the rooms. PandaDoc's details API
  exposes no payment fields, so the status is the only signal; "Mark as
  paid" in PandaDoc produces the same `document.paid`. A template with no
  payment step goes straight to `document.completed`, which is never a
  payment: its rooms wait for "Paying by check" or a manual booking.
  **Installments** (a PandaDoc payment plan, set only in PandaDoc's editor;
  the public API can't set or read payment schedules) keep the document in
  *waiting_pay* until the last installment is paid, with no webhook or
  details field per installment. The coordinator marks the first one with
  **First payment received**, the same switch as Paying by check with
  `event_contracts.manual_payment_kind = 'first_payment'` (see below).
  The standard templates use one-time payments plus separate Final Payment
  documents (checked 2026-09-24). Unverified ways to detect the first
  installment automatically: a Stripe webhook on Whitewater's account
  (PandaDoc collects through Stripe), or PandaDoc's document history if the
  API exposes it. Options for choosing the schedule from the portal are in
  `docs/plan-2026-12-whitewater-meeting.md` (D2).
- **Paying by check / First payment received:** a coordinator-only switch
  on a signed, unpaid contract (`markContractPayingByCheck`, with `kind`
  `check` or `first_payment`, stored in `manual_payment_kind` next to
  `pay_by_check_at`) counts as the payment and books the rooms at once.
  `first_payment` is only offered while PandaDoc shows *waiting_pay*; the
  dashboard reads it as **Signed, installments pending**
  (`installments_pending`). The contract stays *waiting_pay* in PandaDoc until someone
  marks it paid there, so the dashboard shows it as **Signed, check pending**
  (`contractDeadlineState` → `check_pending`) rather than plain unpaid.
- **Payment status** on the event is still the GHL-synced field; the
  contract-level note (`contractPaymentLabel`: Paid / Paying by check /
  Payment pending / No PandaDoc payment) is what the event page, dashboard
  and Contracts page show.

---

## 4. Configuration quick reference

All in `.env.local` (see `src/lib/env.ts` for the full list):

| Variable | Breaks what when missing/invalid |
| --- | --- |
| `GHL_ACCESS_TOKEN` / `GHL_LOCATION_ID` | All GHL sync; coordinator dropdowns fall back to read-only; Opportunities page shows empty states |
| `GHL_WEBHOOK_SECRET` | Inquiry and reply webhooks reject deliveries (sent as the `x-portal-webhook-secret` header) |
| `GHL_PIPELINE_ID` / `GHL_PLANNING_STAGE_ID` | Planning-stage moves; Opportunities pipeline board |
| `GHL_BOOKED_STAGE_ID` | Contract-signed move to the Booked stage (logged as a skipped warning when missing) |
| `PANDADOC_API_KEY` | Contracts tab can't create documents; portal shows no signing; template picker explains |
| `PANDADOC_TEMPLATE_ID` | No default template preselected (coordinators pick one per contract) |
| `PANDADOC_SENDER_EMAIL` | Optional. The PandaDoc workspace member who owns and sends every contract; defaults to `groupsales@whitewater.org`. `none` falls back to PandaDoc's default, the API key's owner (Austin), which is who PandaDoc's emails came from before 2026-12-16 |
| `PANDADOC_WEBHOOK_KEY` | Webhook deliveries rejected (401); signer completion + page refresh still work |
| Field id vars (`GHL_OPPORTUNITY_EVENT_FIELD_ID`, `GHL_PORTAL_LINK_FIELD_ID`, `GHL_DATE_OF_INTEREST_FIELD_ID`) | The respective field reads/writes |
| Supabase vars | Everything — auth, data, storage |
| `SUPABASE_STORAGE_BUCKET` | Where signed contract PDFs are archived (defaults to `event-uploads`; production uses `event-portal-uploads`). Must name a bucket that exists: in September 2026 archives failed with `Bucket not found` because the Vercel value was wrong (first another variable's name, then a typo). Contracts missing a PDF retry on their own once it's right |
| `MAILGUN_API_KEY` | Password-reset and coordinator-assignment emails (with `MAILGUN_DOMAIN`, `EMAIL_FROM`) |
| `EMAIL_FROM` | Every email. Format `USNWC Event Portal <no-reply@mg.whitewater.org>`. In Vercel enter it **without** surrounding quotes: `.env.local` quotes are stripped when loaded, but Vercel keeps them, and Mailgun then rejects the sender ("from parameter is not a valid address") |
| `CONTRACT_APPROVAL_EMAILS` | Optional. Who is emailed when a contract waits for approval, comma-separated; defaults to Danielle and Sarah (`src/lib/env.ts`). `none` sends nobody |
| `SALESFORCE_DOMAIN` / `SALESFORCE_CLIENT_ID` / `SALESFORCE_CLIENT_SECRET` | Salesforce contact pulls (migration staging) |
| `NEXT_PUBLIC_SENTRY_DSN` | Error tracking. Unset = Sentry is off. `next dev` never reports, even with it set (`sentryEnabled`). Must be set at **build** time (Vercel: Production, plus Preview if wanted); the browser reads it from the bundle |
| `SENTRY_AUTH_TOKEN` / `SENTRY_ORG` / `SENTRY_PROJECT` | Build-time source map upload so Sentry shows our real file and line. Missing = upload skipped, errors still arrive with minified traces |
| `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE` | Optional. Share of requests timed for performance, 0–1; default `0.1` |

A GHL **401** in the dev logs means the access token is expired/invalid —
coordinator pickers go read-only and pipeline views go empty until it's replaced.

---

## 5. GHL configuration

### Inquiry webhook (GHL → app)

Set up once per environment, in the GHL workflow that runs on a website
inquiry (**Group Sales Inquiry: Step 1 - Form Submission**): a *Webhook*
action right after *Create opportunity*, named "Portal: create draft event".

- Method `POST`, URL `https://<app host>/api/ghl/opportunities/inquiry`
  (production: `https://groupsales.whitewater.org`; the old
  `whitewater-client-event-portal.vercel.app` host 308-redirects there, but
  don't count on GHL's webhook POST following a redirect — use the new host).
- Header `x-portal-webhook-secret` = the app's `GHL_WEBHOOK_SECRET`.
- Custom data `ghl_opportunity_id` = `{{opportunity.id}}` **and**
  `ghl_contact_id` = `{{contact.id}}` (`ghl_location_id` = `{{location.id}}`
  is sent too but defaults to config). The app reads contact and event
  details from GHL itself; any field the delivery carries wins. The contact
  id is the safety net: on a form-submission trigger GHL does not reliably
  fill `{{opportunity.id}}`, and a delivery with an empty opportunity id is
  resolved to that contact's newest open opportunity in the pipeline.
- GHL sends the custom data in one of two shapes: each pair at the top level
  of the body (older), or nested under `customData` (current; the Step 1
  workflow switched when it was re-saved on 2026-11-19). The route reads
  both (`flattenGhlCustomData`, `src/lib/ghl/webhook-body.ts`). An empty
  opportunity id is first taken from GHL's standard data — its top-level
  `id` when the body describes an opportunity (`pipeline_id` /
  `opportunity_name` present, `id` not the contact) — before the contact
  fallback.
- The app must be reachable from the internet. For local testing,
  `cloudflared tunnel --url http://localhost:3000` prints a temporary
  `trycloudflare.com` host (new every run).
- Success is a `create_inquiry_event` row in the integration log; a
  duplicate delivery logs `create_inquiry_event_duplicate` and reuses the
  event. Any delivery the route turns away — wrong or missing secret,
  invalid payload, or a failure while creating the event — logs
  `inquiry_webhook_rejected` (status error) with the HTTP status and a
  summary of what the delivery carried, so a missing draft is diagnosable
  from Admin → Integration Logs without Vercel logs. No row at all means
  GHL never called the app: check the workflow's Execution logs and its
  re-entry setting (a contact that already went through the workflow —
  e.g. a second test with the same email — is not re-enrolled unless
  "Allow re-entry" is on). If nothing arrives, the New inquiry page's
  backfill list uses the same code path (`inquiry_event_backfill`).

Wired for the Event Sales pipeline on 2026-09-15. Any other form or pipeline
that should produce portal events needs its own workflow with the same
action.

### Revised Proposal Link field

The portal writes each event's proposal links to two opportunity fields
(§2). **Proposal Link** already exists. **Revised Proposal Link** has to be
created once in GHL (Settings → Custom Fields → Opportunity): single-line
text, with the key `opportunity.revised_proposal_link`. **Done 2026-09-29**
(id `GZzM6lXad23aeEhZfsjX`). If it's ever deleted, the portal writes only
Proposal Link and logs a warning; once it's back, the next sync of each
event's contracts fills it.

### Customer replied webhook (GHL → app)

Drives the **New reply** flag on Opportunities cards and stage tabs (§2) and
the replies in the top bar's bell.
One workflow per environment:

- Trigger **Customer Replied** (any reply channel).
- Action **Webhook**, method `POST`, URL
  `https://groupsales.whitewater.org/api/ghl/replies`.
- Header `x-portal-webhook-secret` = the app's `GHL_WEBHOOK_SECRET` (same as
  the inquiry webhook).
- Custom data `ghl_contact_id` = `{{contact.id}}` (the route also accepts
  GHL's default `contact_id`).

It fires on every inbound message, so the route stays quiet: rejected
deliveries (401 bad secret, 400 no contact id) go to the server log, not
integration_logs. A 500 means the database write failed and GHL may retry.
To check it end to end, reply to a test contact and watch the card.

### Event link in GHL's notifications to coordinators (plan D4)

GHL's own emails to staff (Customer Replied notifications and the like)
link to the GHL conversation, which tempts coordinators to answer from
email. The app writes each event's staff page to the contact's **Event
Link** field so those emails can link to the portal instead. GHL side, once:

1. ✅ Contact custom field **Event Link** (single-line text, key
   `contact.event_link`, id `L8qBIvkfgyAOBeiLGKJ7`), created 2026-12-08
   through the API. The app finds it by key.
2. In each notification email to a coordinator, add a line such as
   "Open the event and reply from the portal: `{{contact.event_link}}`".
3. ✅ Ran 2026-12-08 (18 contacts written, 0 failed). To re-run, backfill
   contacts whose events already exist:
   `PORTAL_BASE_URL=https://groupsales.whitewater.org npx tsx --env-file=.env.local scripts/backfill-event-links.ts`
   (dry run), then again with `--apply`.

Opportunity-triggered workflows can use
`https://groupsales.whitewater.org/admin/events/{{opportunity.event_planning_app_id}}/steps`
without the new field.

### Private Integration scopes and follow-up pauses

**Private Integration scopes** the token needs beyond the basics (Settings →
Private Integrations in GHL): *write conversation messages* (drawer replies),
*view templates* / `locations/templates.readonly` (snippet menu), *edit
contacts* / `contacts.write` (follow-ups pause tag, contact owner on coordinator
assignment). Each missing scope
surfaces as a labeled 401 message in the feature it gates.

**GHL workflow checklist for follow-up pauses** (someone with workflow
access does this once in GHL; the portal only sets and clears the tag):

1. In every chase workflow (the automated "haven't heard back" sends),
   add an **If/Else** step immediately before each send action:
   *Contact tag* → *includes* → `follow-ups-paused`. Route the "yes"
   branch around the send so the contact skips that message but stays in
   the workflow; the "no" branch sends as before.
2. Backstop for deals that book or die inside GHL: a small workflow with
   two triggers — *Opportunity stage changed* to **Booked** and to
   **Lost** — whose only action is *Remove Contact Tag*
   `follow-ups-paused`. (The portal lifts the tag itself when a contract
   is signed and on each dashboard load, but this keeps GHL self-consistent
   even if nobody opens the portal.)
3. Don't create the tag by hand; the portal adds it the first time someone
   pauses, and GHL creates tags on first use.

**Contact owner backfill.** Coordinators assigned before 2026-09-23 were
written only to the opportunity, so their contacts showed *Unassigned* in
GHL. `scripts/backfill-contact-assignments.ts` catches up every contact from
the pipeline's open and won opportunities (`--include-closed` adds lost and
abandoned; `planContactAssignments` in `src/lib/ghl/contact-assignment.ts`
picks the newest open opportunity per contact). Dry run by default,
`--apply` writes, re-runs skip contacts already on the right user:

```
npx tsx --env-file=.env.local scripts/backfill-contact-assignments.ts --apply
```

Run against production on 2026-09-23 (3 contacts updated). Reassigning in
GHL itself still only changes the opportunity; the contact owner follows
only assignments made in the portal.

---

### Step 3 coordinator chase (tag trigger)

GHL's workflow **"Group Sales Inquiry: Step 3 – Coordinator Follow-Up"**
used to start on the *User Replied* trigger, which only fires for a message
a user types in GHL's own Conversations screen. Portal sends go through
`POST /conversations/messages` as the location, not a user, so the chase
never started from the drawer. Cathy rebuilt the workflow on 2026-09-21:

1. **Trigger:** Contact Tag → *Tag added* includes `coordinator-intro-sent`.
2. **Remove Tag** `coordinator-intro-sent` (first action, so a later intro
   email can re-add it and re-enrol the contact).
3. Add tag *Group Sales - Step 3 Waiting for Response*, wait 48 hours,
   conditions, chase email (unchanged). Allow re-entry, allow multiple
   opportunities, stop on response, published.

The portal's side (2026-09-22): the conversations drawer sends the names of
the snippets inserted into a message (`snippetNames`), and
`sendConversationMessage` adds the tag after a successful send when any
name contains **"EC Welcome"** (or the older "Event Coordinator Welcome") —
rule in `src/lib/ghl/coordinator-intro.ts`. Logged as
`coordinator_intro_tag`. Rename a snippet away from that phrase and it
stops starting the chase. Known gaps, deliberately left: a contact still
enrolled is skipped on re-entry (a second intro inside 48h doesn't restart
the clock), and *Stop on response* only sees replies to messages the
workflow itself sent, so a client answering the portal's intro during the
wait may still be chased — both fixed in GHL by replacing *Wait 48 hours*
with a wait that ends on reply or timeout.

### Step 4 proposal chase (stage trigger)

GHL's proposal chase triggers when the opportunity enters **Proposal
Sent**; the workflow itself needs no change. The portal moves the stage
(2026-09-22) after a successful drawer send whose `snippetNames` include
one containing **"proposal"** (rule in `src/lib/ghl/proposal-sent.ts`),
not on PandaDoc approval: approval only produces the link, and a chase for
a proposal the client never received would be wrong. The stage is found
by name in the configured pipeline (no env var), the opportunity is the
card the drawer was opened from, else the portal event's
`ghl_opportunity_id`, and it must belong to the message's contact. It
only moves forward from New Inquiry / Contacted / Planning; Proposal Sent,
Booked, and Lost are left alone. Logged as
`opportunity_move_to_proposal_sent`; a failure never fails the send.
Renaming the stage or the snippets away from "proposal" breaks it.

### Chase tags (card badges)

The Opportunities cards name the GHL chase a contact is on from the
contact's tags: any tag matching *Step N … Waiting for Response* (GHL
stores tags lower-cased), read by `chaseFromTags` in
`src/lib/admin/opportunity-badges.ts` from the opportunity search's embedded
contact (no extra call). Step 1 → **Inquiry chase**, Step 3 → **Coordinator
chase**, Step 4 → **Proposal chase**, any other step → "Step N chase"; the
highest step wins when several are present. The badge is grey while the
contact's follow-ups are paused and amber on a Booked or Lost deal (a tag
the Booked/Lost workflow should have removed).

GHL-side setup (someone with workflow access; the portal only reads):

1. **Step 1: Form Submission** and **Step 4: Proposal**: first action *Add
   Contact Tag* `Group Sales - Step 1 Waiting for Response` /
   `Group Sales - Step 4 Waiting for Response`; last action *Remove Contact
   Tag* (the same tag). Step 3 already adds `Group Sales - Step 3 Waiting
   for Response`; check that it removes it when the chase ends.
2. **Client replies** (Step 3: Client Replied): remove all three tags, and
   remove the contact from the Step 1, 3 and 4 workflows. *Stop on
   response* only sees replies to the workflow's own emails: on 2026-09-24
   a test client who answered the portal-sent proposal still got two
   Step 4 reminders afterwards.
3. **Booked/Lost - Remove from Chase**: also remove the three tags.

Not yet verified live: how quickly a tag change reaches the opportunity
search's embedded contact. Check it the first time a chase tag is added.

### Email sender

A drawer email is sent with `emailFrom` set to the person signed in to the
portal: `Name <address>`, the name and address of their GHL user (matched
by login email), or the bare login address when no GHL user matches
(`formatEmailFrom`, `src/lib/ghl/email-from.ts`; the route's `senderFor`).
Without `emailFrom` GHL picks the sender itself, and a test Danielle sent
on 2026-11-30 reached the tester as coming from Austin. Under **View as**
the sender is still the manager's own login, like the rest of attribution.

GHL's docs describe `emailFrom` only as "Email address to send from": the
`Name <address>` form and which addresses the location's email service
will send from are **not yet confirmed with a live send**. If GHL refuses
the send (a 4xx other than 401), `sendConversationMessage` sends it once
more without `emailFrom` so the message still goes out; the
`conversation_message_send` log row then has `email_from: null` and
`email_from_refused` with the From that was turned down. A normal send
logs `email_from`. The signature is separate and unchanged: still the
contact's assigned user's.

### Email signatures

Each coordinator's signature is set in GHL only (Settings → My Staff → edit
the user → Email Signature). Emails sent from the conversations drawer end
with GHL's `{{user.email_signature}}` tag (`appendEmailSignature`, added in
`sendConversationMessage`), and GHL fills it as the email goes out. Found
with two test sends to Austin's own contacts on 2026-09-24:

- The public API can't read a signature. `GET /users/{id}`, `GET /users/`,
  and `GET /users/search` all leave it out after one is saved, and no
  signature endpoint exists, so the drawer names whose signature it will
  be instead of previewing it.
- GHL merge-renders Conversations API emails, using the contact and the
  **contact's assigned user** as `{{user.*}}`. A `userId` in the send is
  ignored for email (the message is recorded under the assigned user), so
  the signature is the assigned coordinator's whoever sends. An assigned
  user with no signature renders as nothing; the route skips the tag for
  a contact with nobody assigned.
- GHL added no signature of its own to the API sends. If emails ever show
  two, check the user's "Enable signature on all outgoing messages" box.

The contact owner only follows coordinator assignments made in the portal
(see the backfill note above), so reassigning an opportunity in GHL keeps
the old coordinator's signature on that contact's emails until the contact
is reassigned too. The email snippets still end with a typed sign-off
(`{{user.first_name}}` or `{{opportunity.assigned_to}}`, then "Whitewater
Group Sales Team") that now sits right above the signature; trimming it is
a snippet edit in GHL.

## 6. Keeping the docs current

When you ship a feature, ask:

1. Does it add or change a **step in the event lifecycle**, a **screen**,
   or something a coordinator does? → update [manual.md](manual.md) (plain
   language, no code paths, env vars, or log names — it is shown to users
   in the app) and bump its _Last updated_ date.
2. Does it **read/write GHL or PandaDoc**? → update section 2 here *and* the
   field table in [ghl-custom-fields.md](ghl-custom-fields.md).
3. Does it need **new env/config or GHL-side setup**? → sections 4 and 5.
4. Add a changelog row below and bump the _Last updated_ date at the top.

## Changelog

| Date | Change |
| --- | --- |
| 2026-12-30 | **Coordinator approval email** (Cathy's comment on the steps doc). When the sync sends an approved document, `claimApprovalDone` moves `pandadoc_status` to `document.sent` (once only, and it still fires when the first send failed), then `notifyContractApproved` emails the event's coordinator (`contract_approved_email` log). `getEventRecipient` (`src/lib/email/event-recipient.ts`) is shared with the rejection email. The manual no longer says proposals come from GHL. |
| 2026-12-30 | **Local errors stay out of Sentry.** `sentryEnabled()` (`src/lib/observability/sentry-scrub.ts`) turns reporting on only when a DSN is set and `NODE_ENV` is `production`, for the server, edge and browser setups. Local errors still show in the terminal and browser. A production build run locally (`next build` + `next start`) with a DSN still reports. |
| 2026-12-30 | **Dark and forest palettes match Bandito.** The `dark` (navy) and `forest` (charcoal plum, sage, bright green) blocks in `src/app/globals.css` are copied from Bandito (`upperpond`, `web/src/app/globals.css`), including the forest chart colors. New tokens: `--chrome` (rail and top bar), `--brand-mark` (the W: red in light, white in dark, lime in forest) and `--avatar` / `--avatar-foreground` (profile button). Accent shades the portal uses but neither theme defined (e.g. `red-800`, `sky-700`, `rose-900`) now have values, so error messages and links are readable in both. Light theme and client portal unchanged. |
| 2026-12-30 | **Notification bell, approval email, profile button** (asks from the 12-30 meeting). *Bell:* nothing is stored; `GET /api/admin/notifications` works the list out from current state (`src/lib/admin/notifications.ts` reads, `notification-rules.ts` decides who sees what, tested). Sources: `ghl_contact_replies`, `event_contracts` in approval/rejected, `contract_approved` integration logs from the last 7 days, client vendors/uploads/checklist sections/facilitators needing review. Local tables only, except that a reply from a contact with no portal event looks up the open opportunity's owner in GHL (one sweep, cached 5 minutes). Polled each minute by visible tabs, and refreshed after a conversation is read (`notification-events.ts`). "Approved" is news with nothing to clear it, so opening it is remembered in localStorage (`admin-notifications-opened`), per browser. Replies share one seen flag per contact, as before. *Email:* `notifyContractApproval` runs when the contract sync moves a contract into `approval`; the status change is claimed with a conditional update so a webhook and a page refresh can't both send. Logged as `contract_approval_email`; not retried. Recipients: `CONTRACT_APPROVAL_EMAILS`. *Profile:* initials from the matching GHL user's name, else the email; Sign out moved into its menu. |
| 2026-12-30 | **Conversation beside the contract form.** `ConversationView` (split out of the drawer in `contact-conversations.tsx`) also renders docked in `conversation-panel.tsx` on the Contracts tab, from 80rem wide; narrower it covers the screen on request. One mounted element for docked / full screen / hidden, so drafts survive. Shown or hidden is remembered in localStorage (`admin-contract-conversation`). A panel that opened by itself loads with `GET …/conversations?peek=1`, which leaves the New reply flag; `POST …/conversations/seen` clears it on first use. Search (`src/lib/ghl/message-search.ts`) filters the loaded messages and marks words with the CSS Custom Highlight API; it covers what GHL returned (the last 100 messages per conversation), and is in the drawer too. The contract form's grids now follow the form's own width (container queries), not the screen's. |
| 2026-12-30 | **Final balance and invoice links fill in.** `[FINAL BALANCE LINK]` / `[FINAL INVOICE LINK]` (typed in four GHL email snippets) and the portal-only tags `{{opportunity.final_balance_link}}` / `{{opportunity.final_invoice_link}}` fill with the Customer View link of the event's newest sent contract made from a PandaDoc template whose name contains "Final Payment" (`src/lib/contracts/final-payment-link.ts`; templates matched by name, so renaming them breaks it). Balance: only while unpaid (`document.paid` or Paying by check ends it). Invoice: paid or not. The deposit contract is never used as a stand-in. With no match the placeholder stays and Send stays off. In the Salesforce archive, 563 of 1,052 signed 2026 events had a Final Payment document. |
| 2026-12-30 | **Conversations drawer: full screen, formatted history, snippet placeholders** (asks from the 12-30 meeting). *Full screen:* `SlideOver` size `"wide"` became `"full"` (no max width; closes by X or Escape, as no backdrop shows); thread and reply box split 3:2 from `lg`, bubbles cap at 48rem. *Formatting:* GHL's message list returns email bodies as plain text labelled `text/html`, so `htmlToText` collapsed their line breaks. The list body now goes through `textFromMaybeHtml`, and each email's HTML is read from `/conversations/messages/email/{id}` into `GhlConversationMessage.html` (`sanitizeEmailHtml` → `linkifyHtml` → `messageDisplayHtml`): the newest 40 single emails per conversation, 8 at a time, cached in memory per process (500 emails). A reply whose quoted history is cut, or an email whose fetch fails, shows `body` as text. *Snippets:* the "[Coordinator Name]" that reached a test contact on 12-28 was typed into the EC Welcome Text snippet in GHL, not a tag (fixed there on 12-30). `findSnippetPlaceholders` now finds bracketed notes that came with an inserted snippet, and Send stays disabled until they're gone; brackets the coordinator types are ignored. `{{opportunity.assigned_to}}` / `{{user.*}}` fall back to the contact's assigned GHL user when the event has no coordinator or the card has no portal event, and `{{business.name}}` fills with the contact's company, as GHL does. |
| 2026-12-29 | **PandaDoc sends retry while the document isn't ready.** A contract edit on 2026-12-14 failed because PandaDoc answered the re-send with a 409 "isn't ready for a status transition yet", which left the contract in draft. `sendPandaDocDocument` (new contracts, edits, and sends after approval) now tries again after 1, 2, 3 and 4 seconds on that answer only; any other failure is returned at once, since the send may have gone through. `src/lib/pandadoc/send-retry.ts`, tests in `tests/pandadoc/send-retry.test.mjs`. |
| 2026-12-29 | **First Sentry issues.** (1) *Proposal links* (GROUP-SALES-PORTAL-3): events whose opportunity was deleted in GHL retried the write on every contract sync. A 404 `OPPORTUNITY_NOT_FOUND` is now logged once as a warning and remembered in `ghl_snapshot.missingOpportunityId` (§2 sync table). (2) *Titles*: background failures arrived in Sentry titled `h.direction` (the minified caller). `logIntegrationEvent` now sends a real error named after the event type (`src/lib/observability/integration-error.ts`), with the vendor's HTTP status as the `vendor_status` tag and part of the grouping, so existing issues regroup once. (3) *Contract create* (GROUP-SALES-PORTAL-4) needs no code: PandaDoc's sandbox key refuses client addresses (403) until the production key is in place. |
| 2026-12-18 | **Audit, remaining items** (security, performance, tests, cleanup; three branches merged). **Security:** sign-in and password-reset throttling (`src/lib/security/rate-limit*.ts`; 5 failed sign-ins per email / 20 per IP per 15 min, 3 reset emails per email / 10 per IP per hour; counters keyed by SHA-256, in table `rate_limit_counters` via `rate_limit_hit` / `rate_limit_clear`, migration `20261218100000_rate_limits`, which also revokes `sf_booked_business_report` from PUBLIC (S13); **fails open with a console warning until that migration is applied**). Reset links come from `getPortalOrigin()` (`PORTAL_BASE_URL`, never the Host header). `src/proxy.ts` returns 403 for `/api/*` requests whose `Origin` isn't the portal's, except the four server-to-server webhooks (S7). Every GHL webhook uses `webhookSecretMatches`; unauthenticated inquiry calls log to the console only (S8, S9; `events/create-draft` is unused but kept). Merge tags inside HTML attributes insert the escaped value, or "TBD" for a non-http(s)/mailto/tel scheme, and portal checklist/schedule HTML and GHL snippets are sanitized again after tags resolve (S10). Uploads: type from the extension checked against the file's first bytes, 100 client files or 500 MB per event (S12). **Performance:** GHL users, pipeline and custom-field index cached 5 min (`src/lib/ghl/lookup-cache.ts`, `unstable_cache` + React `cache`; failures aren't cached). Opportunities search updates the URL with `history.replaceState` (no server re-render per keystroke); conversation sync in `after()`, two data waves instead of three. Won tab defaults to the past year (`won-range.ts`), cached 5 min, up to 3,000 rows, 200 drawn before "Show all", warns when GHL had more. Dashboard pause reconciliation runs in `after()` at most every 5 min per instance from one open-opportunity sweep. Event Details/Contracts/Steps render from the database; `event-vendor-refresh.tsx` POSTs `/api/admin/events/[eventId]/refresh` (staff only), which syncs GHL/PandaDoc unless synced in the last 2 min and refreshes the page only if a fingerprint changed. Contract syncs bounded (`map-limit.ts`, 4 events at once, one event's contracts in order): page view does the stalest 25 in `after()` with a 60 s budget; Refresh statuses 60 with a 15 s budget, leftovers in `after()`. Room Calendar loads rooms/events/GHL users once and aborts stale week loads. Reports page past 1,000 rows (`select-all.ts`); checklist-section counts were likely undercounted before. `src/proxy.ts` uses `getClaims()`. Indexes in migration `20261218110000_performance_indexes`. **Tests and cleanup:** money-path decisions moved to pure modules and tested (`src/lib/contracts/sync-rules.ts`, `src/lib/pandadoc/webhook.ts`, `src/lib/ghl/opportunity-snapshot.ts`); fixed the PandaDoc signature check returning 500 on a non-ASCII signature. `npm test` loads `tests/setup/resolve.mjs` (resolves `@/` and `server-only`). Database types generated into `src/types/database.generated.ts`, wrapped by `database.ts` (rate-limit types added by hand until that migration is applied; regenerate then). `import "server-only"` in 26 `src/lib` modules, not in ones `scripts/` load via `tsx`. Client portal error page `src/app/e/[token]/error.tsx`. Dead first-generation schedule code removed (unused tables `checklist_templates`, `checklist_template_items`, `event_checklist_items`, `coordinators` left in place). `.github/dependabot.yml` (npm weekly, Actions monthly). Tests 340 → 424. |
| 2026-12-18 | **Error tracking with Sentry** (audit C4, `@sentry/nextjs` 11.28.0, pinned). Files: `src/instrumentation.ts` (server/edge init, `onRequestError = captureRequestError` for Server Components, route handlers, actions and proxy), `src/instrumentation-client.ts` (browser init, router transitions), `src/sentry.server.config.ts`, `src/sentry.edge.config.ts`, `src/app/global-error.tsx` (root error page that reports), `next.config.ts` wrapped in `withSentryConfig` (import from `@sentry/nextjs/config`; source maps upload only with `SENTRY_AUTH_TOKEN`). **Off until `NEXT_PUBLIC_SENTRY_DSN` is set.** Browser events go through the SDK's managed tunnel (a random first-party path such as `/45cwrf`, served by `serveTunnelIntegration()` on the server) so ad blockers don't drop them. **Privacy** (`src/lib/observability/sentry-scrub.ts`): `dataCollection` turns off user info, cookies, bodies, query params, DB/queue data and stack variables, and keeps only a few harmless headers; `beforeSend`, `beforeSendSpan`, `beforeSendLog` and `beforeBreadcrumb` replace every `/e/<token>` anywhere in an event with `/e/[token]` (a client link is a password) and drop cookie/authorization/secret headers. Tested 2026-12-18 against a local stand-in for Sentry: a thrown route error, a browser error via the tunnel, and 9 span batches from client link pages arrived with 0 token or cookie leaks (a first run leaked the token through a console breadcrumb's nested `arguments`, which is why the scrub walks every string). **Background failures:** `logIntegrationEvent` with `status: "error"` also sends a Sentry message (`event_type` tag, grouped per event type, no `details` since they can hold contact data), so the GHL/PandaDoc/Mailgun failures that only showed under System now alert. Traces sample 10% (`NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE`). Tests: `tests/observability/sentry-scrub.test.mjs`. **Live project** (2026-12-18): Sentry org `bellaworks`, project `group-sales-portal` (Next.js); a thrown local route error arrived as GROUP-SALES-PORTAL-1 with a readable stack trace. |
| 2026-12-17 | **Audit fixes: Next 16.5.3, security headers, managers-only delete, client link expiry and reset, check scripts and CI.** From `docs/audit-2026-12-17.md` (items S1, S2, S3, S6, C1, C3). **Dependencies:** next/eslint-config-next 16.3.6 → 16.5.3 (critical/high advisories), sanitize-html 2.19.0, marked 18.4.2, `npm audit fix` for dev tools; `npm audit` now reports 0. **Headers** (`next.config.ts` `headers()`): CSP `frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'` (scripts/styles not restricted: Next's inline bootstrap would need nonces), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy` (`no-referrer` plus `X-Robots-Tag: noindex` on `/e/*`), HSTS, and a `Permissions-Policy` that leaves camera/microphone/payment alone for the PandaDoc signer iframe. `images.unoptimized` turns off `/_next/image` (no `next/image` in the app), and the default `public/*.svg` files are gone. **Delete event** now calls `requireAdminUser()` and the Danger zone renders only for `staff.role === "admin"` (the manual already said managers only). **Client links expire** 30 days after the last event day (`src/lib/client/portal-expiry.ts`, computed from `ghl_snapshot.eventEndDate ?? eventDate`, so moving the event moves the expiry; `expired_at` and `public_expires_at` still end it early; tests in `tests/client/portal-expiry.test.mjs`). On deploy, 10 of the 14 launched events had ended more than 30 days earlier, so their links stopped working. **Reset portal link** (managers, event page → Launch preview) runs `resetPortalLink` in `portal-launch.ts`: new token and hash, clears `expired_at`, writes the new link to the GHL Portal Link field, and logs `portal_link_reset`. The invalid/expired link page on `/e/[token]` and `/e/[token]/schedule` was a leftover placeholder showing the token; it now just asks the client to contact their coordinator. **Delivery:** `npm run check` (= `typecheck` [`next typegen && tsc --noEmit`] + `lint` + `test` [`node --test "tests/**/*.test.mjs"`]), `.nvmrc` 22 and `engines`, a pre-push hook in `.githooks/pre-push` (enable per clone with `git config core.hooksPath .githooks`), and `.github/workflows/check.yml` running the same on pull requests and pushes to main. README rewritten (it still described the first scaffold); AGENTS.md now lists commands, the access-control rules and what needs approval. |
| 2026-12-16 | **PandaDoc contracts come from Group Sales, not the API key's owner.** Documents were created without an owner, so PandaDoc made the key's user (Austin) the owner and sender of every contract and its emails (receipts, reminders, approvals). `createPandaDocDocument` now passes `owner: { email }` and `sendPandaDocDocument` passes `sender: { email }`, from `appConfig.pandadoc.senderEmail` (`PANDADOC_SENDER_EMAIL`, default `groupsales@whitewater.org`). Both are needed: tested 2026-12-16 with throwaway drafts (deleted), owner alone still left `sent_by` as the key's owner; with `sender` it read groupsales@. The dev key accepted both for a bellaworksweb.com recipient. Contracts made before this keep Austin as owner (PandaDoc's `PATCH /documents/{id}/ownership` can move them). |
| 2026-12-16 | **First payment received for PandaDoc payment plans.** PandaDoc's API can't set or read a payment schedule, and a document on installments stays `waiting_pay` until the last one, so the first installment never booked the rooms. Migration `20261216120000` adds `event_contracts.manual_payment_kind` (`check` / `first_payment`, existing marks backfilled as `check`). The Contracts tab's payment box gets a **First payment received** button while PandaDoc shows *waiting_pay*; it runs `markContractPayingByCheck(…, "first_payment")`, so rooms book exactly as for a check. `contractPaymentLabel` reads "First payment received", the dashboard state is `installments_pending` ("Signed, installments pending"), and the coordinator step text mentions it. Test in `tests/admin/contract-signed-steps.test.mjs`. |
| 2026-12-16 | **"Don't email / Don't text" badge on Opportunities cards.** `doNotContactBadge` (`src/lib/admin/opportunity-badges.ts`, first in the column, red): **Don't email**, **Don't text** or **Don't email or text** from the contact's GHL DND (`parseDnd`; contact-level `dnd` counts as both). New input `doNotContact` (null = unknown, no badge). The board reads it live for the cards on screen with `fetchContactsDnd` (`src/lib/ghl/contacts.ts`): `POST /contacts/search` with `filters: [{ field: "id", operator: "eq", value: [ids] }]`, 100 ids per call, in parallel with the local reads; fails soft (no badge; the drawer still checks before sending). The opportunity search's embedded contact has no DND fields, which is why this one GHL read exists. Live check 2026-12-16: the id-list filter returned 3 of 3 contacts with `dnd`/`dndSettings`; two ids plus a bogus one took 311 ms. Tests in `tests/admin/opportunity-badges.test.mjs`; labels checked on a temporary fixture page. Not on the Won tab or the event page. |
| 2026-12-16 | **Drawer sends fail closed on Do Not Disturb.** Checked both channels: `parseDnd` blocks Email on `dndSettings.Email.status` active/permanent (unsubscribe, DND switched on) exactly as it blocks SMS after a STOP, and `POST …/conversations` refuses a blocked channel for either. Gap fixed: when `fetchGhlContact` returned null (GHL error, timeout) the POST skipped the DND check and sent anyway; it now refuses with a 503 ("Couldn't check this contact's Do Not Disturb setting…"). Not covered: the event page doesn't flag DND (the Opportunities cards do, see the next entry up), and a free-text GHL note or an email reply saying "stop contacting me" sets no DND, so nothing in the portal can read it. GHL's own workflow emails and texts skip DND contacts on GHL's side. |
| 2026-12-16 | **Room Calendar runs to 11 p.m.** Whitewater asked: groups regularly run to 9 or 10 p.m., 11 p.m. at the latest. `END_HOUR` (`src/lib/calendar/utils.ts`) 20 → 23, kept below 24 so no grid time (drag, resize, click) rolls into the next day; the time gutter labels the bottom line (11 PM) as well. The reservation form already offered any time of day. Checked on a temporary fixture page: 16 hourly rows, 7 AM to 11 PM, a 6–11 p.m. block reaching the bottom. |
| 2026-12-16 | **Company merges and email-domain matching.** Migration `20261216100000_company_merges_and_domains`: table `company_merges`, function `business_email_domain`, views `company_ghl_inquiries` (adds `entered_key`, `matched_by`, `email_domain`; includes nameless inquiries matched by domain), `company_email_domains`, and `company_directory` (display-name tweak). Rules in §2 "Company merges and email domains". Company page: **Merge into another company** (GHL-only companies; GET search `mergeSearch`, `searchMergeTargets`), **Merged names** with **Undo merge**, and **Possibly the same company** domain suggestions; inquiry rows say when they were matched by email domain. Types added to `src/types/database.ts` by hand. |
| 2026-12-14 | **Facilitator saves keep the contact's tags; returning callers get a new deal.** From an audit of every GHL write after the phone-inquiry tag bug. **Facilitator:** `upsertFacilitatorContact` (`src/lib/ghl/contacts.ts`) sent `tags: ["facilitator"]` in `/contacts/upsert`, so saving a facilitator whose email or phone matched an existing contact (reachable from the client portal) replaced that contact's whole tag list; it now upserts with no tags and adds the tag with `setContactTag` (failure logged as `facilitator_contact_tag`). **Repeat callers:** the phone inquiry's duplicate check (`findOpenOpportunityForContact`, `src/lib/ghl/phone-inquiries.ts`) searched `status=open`, but the portal closes deals by stage and never sets GHL's won/lost status, so a past Booked or Lost deal blocked a returning client's new inquiry. It now skips opportunities in a closed stage (`isClosedStage` in `src/lib/ghl/stage-move.ts`: the Booked stage id or name, or Lost by name; tested in `tests/ghl/stage-move.test.mjs`). |
| 2026-12-14 | **Phone inquiries no longer wipe a returning contact's tags.** Found while setting up the SMS test: the phone inquiry sent `tags: ["inquiry-phone"]` in `/contacts/upsert`, and GHL treats that as the whole list on an existing contact, so a returning caller lost every other tag (chase tags, `follow-ups-paused`, anything set in GHL). `upsertInquiryContact` (`src/lib/ghl/phone-inquiries.ts`) now sends no tags and adds `inquiry-phone` with `setContactTag`. |
| 2026-12-14 | **STOP texts now hide SMS in the drawer.** Found in the first live SMS test after Whitewater's texting approval: a STOP reply sets the contact's `dndSettings.SMS.status` (and RCS) to `permanent` with message `STOP_KEYWORD`, but `parseDnd` only blocked a channel on `active`, so the drawer kept offering SMS. `parseDnd` moved to `src/lib/ghl/contact-dnd.ts` (no app imports, so it is unit tested in `tests/ghl/contact-dnd.test.mjs`) and blocks on `active` or `permanent`; only `inactive` or no entry leaves a channel open. |
| 2026-12-09 | **Rooms match Salesforce; the import books them.** Austin confirmed the room list can match Salesforce's Facility Rental picklist exactly, plus Jack's Garage. Migration `20261209100000_rooms_match_salesforce` (renames Ridge Pavilion → Ridge, South Ridge Pavilion → South Ridge, Overlook Barn → Barn, Basecamp Classroom → WW Classroom, Old Stage → Belmont Abbey Stage, Big Drop → BD - 1 Tent, keeping their bookings; adds the other twelve Salesforce facilities and Jack's Garage; hides the four rooms Salesforce lacks). New imported events book their facilities as booked reservations (`planSalesforceRooms`, `addEventReservation` gained `status`); the Pull and import summary reports rooms booked, conflicts and unknown facilities. Tests in `tests/salesforce/event-import.test.mjs`. Migration not applied yet. |
| 2026-12-09 | **Salesforce switch-over phase 1 builds.** Imported Salesforce events with no rooms show on the Events Calendar (month grid and Columns) by date and Salesforce rental time, in their coordinator's color; the Contracts tab is hidden on events that came from Salesforce and aren't in GHL yet, and contract creation refuses them. Details in §2 "Salesforce migration (staging)". Checked on a fixture page in the browser and the new query run read-only against the hosted DB (no imported events yet, so none returned). Owner matching re-checked the same day after Cathy added the GHL users: 78 of 81 booked-ahead events now match a coordinator; Niko Marshall's 3 come in unassigned. Migration `20261204100000` still not applied. |
| 2026-12-08 | **Festival and blackout dates on the calendars (team to-do list).** Coordinators used to add fake Salesforce events for festivals and blackout dates (Tuck Fest 4/24–4/26: don't book groups). New table `calendar_dates` (migration `20261208110000_calendar_dates`, §2; **applied 2026-12-08** on its own, the held Salesforce migration again set aside). Events Calendar: **Add festival or blackout date** button (both views) and an add/edit/delete dialog (`src/app/admin/assignments/calendar-dates.tsx`, server actions in `actions.ts`, `refresh()` after a save). The month grid (`CoordinatorMonthCalendar`, new `calendarDatesByDay` prop) draws a band per date on every covered day, blackouts first, and tints blackout days; the Columns view lists dates in its range (or the coming year). They show to everyone regardless of whose calendar is in view. Room Calendar: `CalendarDatesNotice` (`src/components/calendar/calendar-dates-notice.tsx`) shows the dates in the visible day/week above the grid, linking to that month on the Events Calendar. Until the migration is applied, the list read fails quietly and the add button is disabled with a tooltip saying why. Not done: no warning inside the reservation modal, and no hard block on booking. Tests: `tests/admin/calendar-date-rules.test.mjs`. Checked in the browser on a fixture page (bands, tint, list, Room Calendar notice, dialog, delete confirm); after applying, `saveCalendarDate` / `listCalendarDates` / `deleteCalendarDate` did a save, range read, edit and delete round trip on production with a 2030 test row (deleted), and the anon key reads no rows. |
| 2026-12-08 | **Drawer emails keep their formatting (plan C1).** The email reply box is now a formatting editor, `EmailEditor` (`src/components/admin/email-editor.tsx`): contentEditable + `execCommand`, no new dependency (TipTap wasn't needed for five buttons). Toolbar: bold, italic, underline, bulleted/numbered list, link (⌘K, `window.prompt`; http(s)/mailto/tel only), clear formatting. An empty box starts with `<p>` so Return makes paragraphs. Paste is cleaned in the browser (`cleanEmailHtml`: Google Docs' `<b style="font-weight:normal">` wrapper unwrapped, styled bold/italic turned into `<strong>`/`<em>`, everything but structure dropped). The caret's last spot is kept (`selectionchange`), so a snippet picked from the menu lands where the coordinator was typing. SMS keeps the textarea, and the email draft (`emailHtml`) is separate from the SMS one (`body`); the editor is hidden, not unmounted, on SMS. Server: new `sanitizeEmailHtml` (`src/lib/html/sanitize.ts`): p, br, ul, ol, li, b/strong, i/em, u, a[href], blockquote only; div/h1–h6/td/th become paragraphs; `<li><p>x</p></li>` unwrapped; a list Chrome nests in a `<p>` lifted out; a `<br>` closing a paragraph dropped. `GhlSnippet.html` carries it for email snippets; the message-templates route renders merge tags into it with `renderSnippetMergeTags(…, { html: true })` (values escaped). `POST …/conversations` takes `html` for email (cleaned; its text from `htmlToText` is the empty check and the log body); `sendConversationMessage` uses `html` when given, else `textToEmailHtml(body)` as before. New `linkifyHtml` (`src/lib/ghl/html-text.ts`) links bare URLs outside links and tags, such as a filled `{{opportunity.portal_link}}`. The unfilled-tag warning reads the HTML, so a tag inside a link counts. Checked: all 12 live GHL email snippets clean correctly (read-only); in the browser on a fixture page with GHL mocked, covering typing, snippet at the caret, bold/italic/list, paste, channel switch and the send payload. **Live test 2026-12-08:** one email (the Post-Event Feedback (No Payment) snippet plus a formatted test paragraph) sent through `sendConversationMessage` to Austin's own GHL contact. Austin confirmed in his inbox that italic, bold, bullets, the snippet's link and a bare linked URL all came through, in one font with normal paragraph spacing. It landed in Yahoo's spam folder. That send used GHL's default sender (`sender: null`, From "Whitewater") rather than the drawer's per-person From, and its subject started "[Test]", so it doesn't show whether real drawer emails would go to spam. Tests: `tests/html/sanitize.test.mjs`, `tests/ghl/html-text.test.mjs`, `tests/admin/snippet-merge-tags.test.mjs`. |
| 2026-12-08 | **Companies lists every GoHighLevel inquiry (plan D3).** Migration `20261208100000_company_directory_ghl` (function `company_name_key`, views `company_ghl_inquiries` and `company_directory`; described in §2 "Salesforce migration (staging)"). **Applied 2026-12-08** on its own (the held `20261204100000_salesforce_events` was set aside for the push, so applying that one later needs `supabase db push --include-all`, as it is now older than the newest applied migration). After applying, the SQL `company_name_key` matched `companyNameKey` on all 8,623 Salesforce names; 18 GHL-only companies from 21 inquiries. List: **Salesforce** / **GoHighLevel** badge on every row, a GHL inquiry count under the name, a **Source** filter and a **Latest inquiry** sort (`latest_inquiry_at`). Detail: `getCompanyDetail` returns `kind: "salesforce"` (now with `ghlInquiries`; duplicates matched by name key once the view exists) or `kind: "ghl"`; `GhlInquiriesSection` (`src/components/admin/company-ghl-inquiries.tsx`) lists inquiries newest first with status (Booked/Inquiry), contact, coordinator, event date, the name as typed when it differs, and a link to the event's Steps tab. `[sfId]` accepts URL-encoded `ghl:` ids. `storeInquiryCompany` runs in the inquiry webhook; `scripts/backfill-inquiry-companies.ts` ran 2026-12-08: 21 of 29 inquiry events now carry a company (6 opportunities are deleted in GHL, 2 inquiries gave no company). Checked in the browser on a fixture page (inquiries section); the list page itself needs a manager login, so it was checked through the views' data only. |
| 2026-12-08 | **Event link for GHL's coordinator notifications (plan D4).** New `src/lib/ghl/event-link.ts`: `writeEventLinkToContact` puts the event's staff page (`buildEventStepsUrl`, `src/lib/admin/portal-urls.ts`, `PORTAL_BASE_URL` + `/admin/events/<id>/steps`) into the contact's `contact.event_link` field, found by key (id cached 10 minutes); `clearEventLinkFromContact` blanks it on delete only while it still points at that event. `createOrReuseInquiryEvent` writes it with the event-id write-back (and on a retried delivery whose write-back hadn't succeeded); `deleteAdminEvent` clears it. Never throws; skipped quietly until the field exists in GHL. Logs `contact_event_link_write` / `contact_event_link_cleared`. The coordinator-assignment email now uses `buildEventStepsUrl`. Backfill: `scripts/backfill-event-links.ts` (dry run by default; `--apply` refuses a non-https `PORTAL_BASE_URL`, since `.env.local` points at localhost), planned by `planContactEventLinks` in `src/lib/ghl/contact-assignment.ts` (open deal over closed, then newest). Dry run 2026-12-08: 25 open/won opportunities, 18 contacts with a portal event. Tests: `tests/ghl/contact-assignment.test.mjs`, `tests/admin/portal-urls.test.mjs`. GHL setup in `docs/ghl-custom-fields.md`. |
| 2026-12-08 | **Two bugs from the team's to-do list.** **PandaDoc Account Name:** `Account.Name` was always sent blank. The event sync now stores the opportunity's Company/Organization Name (`INQUIRY_FIELD_IDS.companyName`), falling back to the GHL contact's company, as `ghl_snapshot.companyName` (`GhlEventSnapshot.companyName`, kept by `parseGhlSnapshot`); `AdminEventDetail.companyName` adds the Salesforce account for imported events; `buildContractTokens` sends it. The Contracts tab now runs `syncEventFromGhl` on load too, so a contract made from that tab has current tokens. Existing events pick the company up on their next sync (opening the event, Steps or Contracts page). **Reply spacing in Conversations:** `htmlToText` kept the HTML source's own line breaks, and Outlook puts `\r\n` all through its source. Each paragraph grew blank lines, bullets split from their text, and the stray `\r` stopped `stripQuotedReply` matching Outlook's From:/Sent: header, so the quoted original showed under the reply. It now collapses source whitespace the way a browser does (keeping `<pre>` spacing), drops HTML comments and `<head>`, and renders nested lists indented with `SUB_BULLET` (◦) via `listsToLines`; `textToEmailHtml` reads ◦ lines back as list items. Checked against two real inbound Outlook replies from GHL (read-only); tests in `tests/ghl/html-text.test.mjs`. Notes and tasks use the same converter. |
| 2026-12-04 | **Booked Salesforce events come into the portal (plan E0/E1).** Migration `20261204100000_salesforce_events` adds `events.sf_opportunity_id` (partial unique index), allows `inquiry_source = 'salesforce'`, and adds `SALESFORCE_TO_PORTAL` to `integration_direction`. Import and rules described in §2 "Salesforce migration (staging)"; tests in `tests/salesforce/event-import.test.mjs` and `tests/admin/coordinator-steps.test.mjs`. `InquirySource` type (`src/lib/admin/events.ts`) widened everywhere the source is typed. `AdminEventDetail` gained `sfOpportunityId` and `salesforce` (`parseSalesforceInfo`). UI: **From Salesforce** badge on the event page, Steps tab, Events list and dashboard lists; `SalesforceEventSection` (`src/components/admin/salesforce-event-section.tsx`) on the event page while the event has no GHL opportunity (PandaDoc links and totals managers-only); the company page's booking history links an imported opportunity to its event (`portalEventByOpportunity` in `getCompanyDetail`, fails soft before the migration). A fresh incremental pull ran on 2026-12-04 (accounts 304, contacts 240, opportunities 407, documents 528 upserted). A dry run on that data: 88 booked events from 2026-12-04 to 2027-09, 1 multi-day, 86 signed and 59 paid per their documents, 3 with no contact email. Only Sarah Pence and Danielle Maddox match a GHL user. Olivia Stencel, Logan Farrelly, Savannah Tinsley, Leah Ruden and Niko Marshall have no GHL login, so their events come in unassigned. **Not run for real yet.** Imported events have no rooms (open plan question 2). |
| 2026-12-04 | **Opportunities cards: one Actions menu; Edit contact; plain-words PandaDoc test-key error.** From the 2026-12-04 Whitewater meeting (plan in `docs/plan-2026-12-whitewater-meeting.md`, items A1, A2, D1, D5). The card footer is now **Conversations** (icon plus text, `ContactConversationsButton withText`, no refresh on close) and **Actions** (`OpportunityActionsMenu`, `src/components/admin/opportunity-actions-menu.tsx`): one pop-up whose rows each carry a one-line description. Pause, Move to stage and Change coordinator open inside it as panels (`StageMovePanel`, now the only export of `opportunity-stage-menu.tsx` besides `PanelHeading`; `CoordinatorPickPanel`, shared with the tab's own popover; the pause form uses the new `postFollowUps` helper). View inquiry, Notes, Tasks and Edit contact open the exported `InquiryModal`, `NotesDrawer`, `TasksDrawer` and the new `ContactEditDialog`. A paused contact shows `FollowUpPauseButton` with the new `showPauseControl={false}` (badge + Resume only) and `onChange`, keyed on the pause. `OpportunityInquiryButton` and the `OpportunityStageMenu` trigger are gone. The coordinator tab shows a pencil and an "… click the name" title. **Edit contact:** `normalizeContactEdit` / `describeContactUpdateError` / `contactEditChanges` (`src/lib/ghl/contact-edit.ts`, tests in `tests/ghl/contact-edit.test.mjs`) and `updateGhlContactDetails`. A duplicate email is reported with the other contact's name from GHL's 400 `meta`; that shape is from GHL's docs and was **not checked against a live duplicate**. Also on the event page under the primary contact (`ContactEditButton`, refreshes the page). The card keeps saved details locally, since GHL's search can trail a write. **PandaDoc:** `explainContractError` / `PANDADOC_TEST_MODE_MESSAGE` (`src/lib/contracts/shared.ts`, tests in `tests/admin/contract-errors.test.mjs`) turn the sandbox key's 403 "outside of your organization" into plain words on the event's Contracts tab (stored `last_error` and action errors); the Contracts page shows a short form. Stored errors are unchanged. Checked in the browser on a fixture page with mocked fetches (menu, edit with duplicate and good email, pause, coordinator tab, move panel); not yet against live GHL. |
| 2026-12-01 | **Coordinator Steps tab; one tab row on every event screen.** New page `/admin/events/[eventId]/steps` (`steps/page.tsx`, actions in `steps/actions.ts`) and `EventTabs` (`src/components/admin/event-tabs.tsx`) in the header of the event page (now "Event Details"), Contracts, Checklist and Schedule & Notes, replacing the header buttons and the "Back to event" links. Links that open an event (Events list, dashboard, Opportunities cards, assignments chip, existing-opportunity link on New inquiry, the coordinator-assigned email) go to `/steps`; action redirects and `#vendors` links still go to the event page. The 17 steps, their done rules, the next step and overdue are pure rules in `src/lib/admin/coordinator-steps.ts` (`buildCoordinatorSteps`, tests in `tests/admin/coordinator-steps.test.mjs`); `loadCoordinatorSteps` (`coordinator-steps-data.ts`) gathers the inputs (§2 Coordinator Steps). Manual ticks live in the new `event_step_marks` table (migration `20261201100000`, applied to the hosted database on 2026-12-01 with `supabase db push`); the tab still works when the table can't be read and hides the tick controls. `conversation_message_send` log rows now carry `snippets` and `ghl_opportunity_id`, which is how the two reminder steps tick. `fetchOpportunity` returns `status`. `ContactConversationsButton` takes `label` / `labelVariant` (a text button that refreshes the page when the drawer closes). The event page gained section anchors (`#event-summary`, `#room-bookings`, `#facilitator`, `#uploads`, `#launch`) and `?launch=open` unfolds the launch box. The step list was checked against the manual and the live GHL account, not taken from the mockup: GHL's Step 5 and Step 8 workflows only notify staff; Step 6 emails and texts the client and Step 7 texts them. |
| 2026-12-01 | **Drawer emails come from the sender.** `POST /conversations/messages` was sent with no `emailFrom`, so GHL chose the sender: Danielle's test email arrived from Austin. The conversations route now passes the signed-in user (name and address from their GHL user, matched by email) and `sendConversationMessage` sends it as `emailFrom` (`Name <address>`, `formatEmailFrom` in `src/lib/ghl/email-from.ts`), retrying without it if GHL refuses so nothing is blocked; the integration log records `email_from` / `email_from_refused` (§5 Email sender). **Untested against GHL: no live send yet.** Signature unchanged. Tests in `tests/ghl/email-from.test.mjs`. |
| 2026-11-30 | **Times show in Charlotte time, whatever the server's clock.** The Events Calendar formatted reservation times with date-fns on the server, so on Vercel (UTC) every time read five hours late and evening events landed on the next day. `coordinator-calendar.tsx` and the columns view now place events by `venueDay` and print `formatVenueTime` / `formatVenueTimeRange` (`src/lib/dates/event-dates.ts`); "today", the default month and the Today button use `venueToday()`; `listUpcomingAssignments` turns its from/to days into venue midnights (`venueInstant`). Every other `Intl.DateTimeFormat` given a timestamp (Dashboard and Contracts dates, event page Launched/Viewed rows, contracts manager, review notes, room bookings on the event page, conversations/notes/tasks drawers, client portal uploads and contract signer, Admin users/logs/SF migration) now passes `timeZone: VENUE_TIME_ZONE`. Plain yyyy-MM-dd dates are unchanged: they aren't instants. Rule going forward: never format an instant on the server without the venue zone. |
| 2026-11-30 | **Coordinators see every coordinator's work; only managers assign coordinators.** Lists are scoped by `resolveViewScope` (`src/lib/admin/current-coordinator.ts`) → `{ everyone, me, own, whose }` (`ViewScope` in `event-filters.ts`; the filters' `isManager` flag is now `everyone`): managers see everyone; a coordinator sees their own work unless their `portal_coordinator_view` cookie (`COORDINATOR_VIEW_COOKIE`, `resolveCoordinatorView` in `view-as.ts`, read only for coordinator logins, 8 h, cleared on sign-out) picks `all` or another coordinator login. It never changes the role, unlike a manager's View as (`portal_view_as`, unchanged). Set by `setCoordinatorViewAction` from the top bar's `CoordinatorViewMenu`; `/api/admin/view-as-users` now answers coordinators too. Applied on Dashboard, Events, Opportunities (Pipeline and Won), Contracts and the Events Calendar; the coordinator filters show whenever the scope is everyone. Event pages no longer check the coordinator (`event-access.ts` and the Events page's `?denied=1` note are gone). Contract approval was already manager-only (PandaDoc links shown to managers only). `canAssignCoordinators` (`roles.ts`) is the one rule for assigning: `requireCoordinatorAssignerApiUser` (403) on `/api/calendar/coordinator-assignment` and `/api/ghl/opportunities/[opportunityId]/coordinator`, a check in `updateEventCoordinatorAction`, phone intake drops a coordinator's `coordinatorGhlUserId` (and skips the expedited-needs-a-coordinator rule for them), and reservation create/update by a coordinator ignore `coordinator_id`/`coordinator_name` from the body and take the linked event's coordinator (`getEventCoordinatorName`, from `ghl_snapshot.planner.name`). The pickers are hidden for coordinators: Opportunities card tab (a plain label), event page Coordinator field, reservation modal (`canAssignCoordinator` via `RoomCalendar` and `CreateEventButton`), phone intake. A manager viewing as a coordinator runs with the coordinator role, so the same limits apply to them. |
| 2026-11-30 | **Links in the conversations drawer show as chips.** Message bodies stay plain text, but `MessageBody` (`src/components/admin/contact-conversations.tsx`) renders them through `splitMessageLinks` (`src/lib/ghl/message-links.ts`, tests in `tests/ghl/message-links.test.mjs`), which finds `label (url)` from `htmlToText`, `label [url]` / `label <url>` from plain-text emails, and bare URLs in texts, and returns text and link pieces. Each link becomes a chip showing its hostname (no `www.`), opening the full address in a new tab (`rel="noopener noreferrer"`) with the address as its tooltip. A wrapped link alone on its line joins the line above it; sentence punctuation after a bare URL stays outside it; only http(s) addresses become links. Display only: stored and sent text are unchanged. |
| 2026-11-30 | **Assign or change the coordinator from an Opportunities card.** The coordinator tab above each pipeline card ("Unassigned" included) is now a button (`OpportunityCoordinatorMenu`, `src/components/admin/opportunity-coordinator-menu.tsx`) that lists GHL coordinators (ACCOUNT-USER, with their colors), asks for confirmation and posts to the new `POST /api/ghl/opportunities/[opportunityId]/coordinator`. The route checks the id against `listGhlCoordinatorUsers` and calls `assignCoordinatorToOpportunity` (`src/lib/ghl/opportunity-sync.ts`), which looks up the portal event by `ghl_opportunity_id` server-side and reuses `assignOpportunityCoordinator` when there is one, so the GHL writes, integration log and assignment email match the reservation modal; with no event it writes the opportunity and contact `assignedTo` and logs both without an email. The board shows the new name and color straight away and holds it until the server reports a different coordinator (same rule as stage moves). Also: the collapsed admin rail flies out to full width over the page on hover (150 ms delay) or keyboard focus; its bottom button reads "Keep open" while flown out. |
| 2026-11-23 | **Inquiry webhook reads GHL's nested `customData`.** From the 2026-11-19 12:40 run on, every Step 1 delivery was rejected with `ghl_opportunity_id is required` and no draft event was created (two inquiries: 2026-11-19 12:40 and 2026-11-20 15:15 Eastern); the last success was 2026-11-19 10:38, on an older version of the workflow. The workflow's step order and custom data keys were correct — the integration log's `received` summary showed GHL now nests the Webhook action's Custom Data under `customData` instead of putting the pairs at the top level, and the route only read the top level. The contact-id fallback also came back empty for the 2026-11-20 delivery (cause not confirmed: GHL's opportunity search may not have indexed a 4-second-old opportunity yet, or the lookup failed). `flattenGhlCustomData` (`src/lib/ghl/webhook-body.ts`) lifts the nested pairs to the top level (a filled top-level value wins), and an empty opportunity id now falls back to GHL's standard-data `id` when the body describes an opportunity (`standardDataOpportunityId`) before the contact lookup. Tests in `tests/ghl/webhook-body.test.mjs`. The two missed inquiries need re-running (or the New inquiry backfill). The replies webhook was not affected (it falls back to the top-level `contact_id`). |
| 2026-10-12 | **Checklist review counts read the sections; first-generation checklist code removed.** A read-only check of the hosted database found `event_checklist_items` and `checklist_templates` empty (0 rows, and no upload points at an item) while `event_checklist_sections` held 28 rows, 3 of them `ready_for_review` — so the review counts had never counted anything. `checklistReviewCount` now counts sections with status `ready_for_review`: on the Events list via `toListItems` → `buildChecklistReviewCountsByEvent` (`src/lib/admin/checklist-review-presenters.ts`, tests in `tests/admin/checklist-review-presenters.test.mjs`), read only for the page's (already coordinator-scoped) events; and in `getAdminDashboardMetrics`, where the count joins `events!inner` so `coordinatorScopeFilter` applies (`.or(scope, { referencedTable: "events" })`) — it was portal-wide before. No dashboard tile renders that metric yet. Reports' "Checklist completion" is now complete sections over all sections on the events in range. Removed as dead: `applyChecklistTemplateAction`, `updateChecklistItemAction`, `completeChecklistItemAction`, `completeClientChecklistItemForToken`, `ClientPortalEvent.checklistItems`, `src/lib/admin/checklist-templates.ts`, `checklist-template-builders.ts`, `checklist-item-editors.ts`, `src/lib/client/checklist-presenters.ts` and their tests, and `recomputeChecklistDueDates` with its calls in `changeEventDates` and the GHL event sync (sections carry no due dates; `checklistDueDatesChanged` / `checklist_due_dates_changed` are gone from the outcome and the log details). **Not done:** the tables `event_checklist_items`, `checklist_templates`, `checklist_template_items`, the `checklist_item_status` enum and `uploads.checklist_item_id` are still in the database and in `src/types/database.ts`; no migration was written. |
| 2026-10-12 | **Meal times and selections (menu planning before the contract) and a Room layout placeholder.** `events.meal_plan jsonb` (migration `20261012110000`, default `[]`) holds meals `{ id, name, time "HH:MM", items[] }`, each item a PandaDoc catalog id with the name, description, category and price **as of the last save** plus a quantity; shape, limits and the pure helpers (`normalizeMealPlan`, `reconcileMealPlan`, `sortMealsByTime`, totals) are in `src/lib/meal-plan.ts`, tests in `tests/client/meal-plan.test.mjs`. The admin event page shows `MealPlanEditor` (`src/components/admin/meal-plan-editor.tsx`): explicit **Save menu**, and a picker that loads the catering list **only when opened** through `loadMealCatalogAction` → `listMealCatalogItems` (`src/lib/admin/meal-plan.ts`), i.e. `listPandaDocCatalogItems` filtered by `isFoodCatalogCategory` — the same source, rule and 5-minute in-memory cache as the contract form, so no scheduled pull exists or is needed and the event page itself makes no PandaDoc call. `saveEventMealPlan` re-reads the catalog and takes every item's name and price from it, not from the browser; an item no longer in the catalog survives only if already saved; if PandaDoc is unreachable, times/names/quantities save and newly added items are held back with a warning. The saved snapshot is what `/e/[token]` renders (meals in time order, names and descriptions, **no prices or quantities**), so the portal never calls PandaDoc; a price change in PandaDoc reaches a saved menu only on its next save. Nothing links the plan to a contract. "Room layout" is a static placeholder on both pages (contents undecided). Both are new `PORTAL_CARDS` keys (`room_layout`, `meals`), so each has a Show / Hide switch. |
| 2026-10-12 | **Event page checklist box shows the real checklist.** The box on the event page still read the first-generation `event_checklist_items` (with its own template picker), while the Checklist tab and the client portal use `event_checklist_sections`; a checklist built on the tab therefore showed as "0 items" on the event page. The box is now `ChecklistSummarySection`: a read-only list of the event's sections with their status, a count of sections the client marked ready, and a link to the Checklist tab. Nothing on the event page writes checklist data any more. **Still on the old table:** `applyChecklistTemplateAction` / `updateChecklistItemAction` (now unused by any screen), the dashboard and Events-list "checklist to review" counts, Reports, and `ClientPortalEvent.checklistItems` — so a section the client marks ready is not counted in those review queues. |
| 2026-10-12 | **Client Card: per-event Show / Hide for the client portal cards.** `events.portal_hidden_cards text[]` (migration `20261012100000`, default `{}` = everything shows) holds the keys of hidden cards; the list of cards and `normalizeHiddenPortalCards` live in `src/lib/portal-cards.ts` (unknown keys, a non-array or a missing column all read as "nothing hidden", so both pages still load before the migration is applied — only saving fails). The admin event page shows `ClientCardToggles` (`src/components/admin/client-card-toggles.tsx`) under the facilitator form: each click sends the whole hidden list to `updatePortalCardsAction` → `setEventHiddenPortalCards` (no redirect, optimistic, reverts on failure). `/e/[token]` skips a hidden card's markup; the hero and the Event Schedule tab are not switchable. **Display only:** the portal's server actions and the contracts API route do not check the list, so a hidden card's form could still be posted by someone holding the token. Tests in `tests/client/portal-cards.test.mjs`. Same change: event page layout — Event summary and the contact/facilitator card sit side by side; a "Client Event" heading above the checklist/vendor/upload sections; Portal activity, GoHighLevel references, Sync metadata and Launch preview are collapsed `<details>` boxes (`DetailSection collapsible`) stacked beside the Danger zone; the "Stored portal path" row is gone. |
| 2026-10-01 | **Rejected contracts: status, notes, and a coordinator email.** `document.rejected` used to fall through `mapPandaDocStatus` to "sent" (shown as Awaiting signature). It is now the app status `rejected` ("Rejected by manager"; migration `20261001100000` widens the check constraint and adds `review_notes`, `rejected_at`, `rejected_by`, `rejection_notified_at`). The approver and note come from the details' `approval_execution` (§2 row), the coordinator is emailed once per rejection (`buildContractRejectedEmail`, tests in `tests/email/contract-rejected.test.mjs`; parser tests in `tests/admin/contract-approval.test.mjs`), and both contract views show a note icon beside the badge (`ContractReviewNotesButton`, `src/components/admin/contract-review-notes.tsx`) opening the notes; the event's Contracts tab also prints them under the contract. `rejected` joins `OPEN_CONTRACT_STATUSES` (so the page-load sync catches a resubmit made in PandaDoc), `EDITABLE_CONTRACT_STATUSES` (edit + re-send is the way back; **untested: the `/draft` call on a `document.rejected` document**), `VALUE_CONTRACT_STATUSES`, the Contracts page's open tab (group "Rejected by manager", sorted after approvals) and the dashboard's awaiting-approval state. The client portal labels it "Being finalized" like approval. No rejected document existed in the workspace to test against; the parser was written from a live `approval_execution` of a waiting/approved document, whose `reject_user`/`reject_message` fields are present and null. |
| 2026-10-01 | **Catalog picker is split by table: food vs everything else.** `CatalogPicker` takes `scope`: `"food"` on a Food & Beverage table (only `isFoodCatalogCategory` items, dropdown "All catering" + catering categories), `"other"` on any other table of a template that has a food table (everything else, "All categories" + those categories), `"all"` when the template has no food table (whole catalog, as before). Asked for so food is taxed only in the food table and nothing else can be dropped in there. The existing "misplaced catering item" warning stays for rows already saved. What counts as food is still the category regex in `src/lib/contracts/shared.ts` (`^\d+\.\s|catering|drinks`); uncategorised items ("Other": Coffee, Hot Chocolate, Whole Rink…) count as non-food, so categorising Coffee/Hot Chocolate in PandaDoc would move them to the food picker. |
| 2026-10-01 | **Catalog picker search matches every word.** A client reported bin rentals "not pulling into" contracts. Checked live: both items ("Bin Rental - Small", "Storage Bin - Large") are in the PandaDoc catalog under Miscellaneous, `listPandaDocCatalogItems` pages all 290 items, and none of the 13 templates carries them as a pricing-table row — nothing was being dropped. The search was a whole-phrase substring over name/category/SKU, so "bin rental" found only one of the two; `CatalogPicker` now requires every typed word somewhere in name, description, category or SKU, in any order. The Food & Beverage picker still opens on "All catering", which hides Miscellaneous until the category is changed (manual, Step 4b). Seven catalog items have no PandaDoc category and show under "Other". |
| 2026-10-01 | **Event pages check the coordinator.** `requireEventAccess(staff, event)` (`src/lib/admin/event-access.ts`) runs on the event page and its Contracts, Schedule and Checklist tabs after the event loads: managers pass; a coordinator passes only when `isCurrentCoordinatorsEvent` matches (the Events-list rule); anyone else is redirected to `/admin/events?denied=1`, which shows a one-time "belongs to another coordinator" banner. Found when a manager switched **View as** to a coordinator while on someone else's event: the page re-rendered as that coordinator and showed it anyway (and the switch back crashed in the browser — not reproduced on the server). Now the switch's refresh lands on the Events list instead. The event server actions (`[eventId]/**/actions.ts`) and the `/api/calendar/*` and `/api/ghl/contacts/*` routes still only check for a staff session (visibility-plan pitfall 5). |
| 2026-10-01 | **Settings is managers-only.** The nav entry renders under `showAdminNav` (with Companies and Admin), `/admin/settings` and both template pages guard with `requireAdminUser`, and the five template server actions (`settings/*/actions.ts`) do too, so a coordinator can't change the templates every new event starts from. The "edit the template" links in the event Schedule and Checklist builders are hidden for coordinators (`canEditTemplate` prop from `staff.role`). The manual's screen guide lists Settings under the managers-only section. |
| 2026-10-01 | **Coordinator Assignments is now "Events Calendar", scoped to the coordinator.** Nav label and page title only — the route stays `/admin/assignments` (the `revalidatePath` calls in the event actions still point at it). Managers see every reservation as before. A coordinator's calendar and Columns view pass `listUpcomingAssignments` through `assignmentsVisibleTo` (`src/lib/admin/event-filters.ts`), keeping reservations whose `coordinator_name` equals their GHL name (case/whitespace-insensitive — the calendar already groups and colors by that text, so this matches what their chip showed); the legend and the `?coordinators=` filter are dropped for them, and Columns shows one column. Note this matches on the reservation's stored name, not the event's `ghl_snapshot.planner` like the other pages (pitfall 4 of the visibility plan): a reservation reassigned in GHL without being re-saved keeps the old name. A coordinator with no GHL match (no name) sees a "No coordinator match" note. Tests in `tests/admin/event-filters.test.mjs`. |
| 2026-10-01 | **Dashboard is scoped to the coordinator.** For a coordinator (`role !== "admin"`, so View as follows), `getAdminDashboardMetrics(coordinator)` counts draft/launched/upcoming with `coordinatorScopeFilter` (`.or()` on the events queries), and the page keeps only events passing `isCurrentCoordinatorsEvent` before any filter — upcoming, vendor submissions, recently signed, needs-attention and paused follow-ups are all keyed by those events; a pause with no portal event is managers-only. The Integration review tile is hidden for coordinators (portal-wide, only actionable from the logs they can't open). The coordinator field is left out of the filter row (`EventFilterFields.coordinatorOptions: null`, `DashboardFilters.showCoordinatorFilter`) and `?coordinator=` is ignored for them. A coordinator with no match gets an amber note and empty lists. Strict, as on Events and Opportunities. |
| 2026-10-01 | **Companies is managers-only.** The nav entry (`companiesNavItem`, `admin-dock.tsx`) renders under the same `showAdminNav` flag as the Admin entry, and `/admin/companies` and `/admin/companies/[sfId]` guard with `requireAdminUser` (coordinators are redirected to the dashboard, as for the Admin section). The only other link into it was already on the managers-only Reports page. The archive spans every coordinator's history, so it doesn't fit a scoped coordinator view. |
| 2026-10-01 | **Opportunities page is scoped to the coordinator.** Both tabs pass the GHL search result through `opportunitiesVisibleTo` (`src/lib/admin/event-filters.ts`) before anything is counted: managers get everything, coordinators only opportunities whose `assignedTo` is their GHL user id (the portal keeps that in step with the contact owner, §2 `assignOpportunityCoordinator`, so it is "my contacts' opportunities"). Strict: unassigned opportunities are on nobody's board. A coordinator whose login matches no GHL user (`resolveStaffCoordinator` → `ghlUserId` null) sees a "No coordinator match" note instead of the board; the search result carries no email/name to fall back on. Stage counts, new-reply dots on tabs, the legend and the coordinator filter all derive from the scoped list, so the legend shows a coordinator only themselves. Still one search per view — no per-card calls. Tests in `tests/admin/event-filters.test.mjs`. |
| 2026-10-01 | **Events page is scoped to the coordinator.** Managers see everything; a coordinator's list, tab counts, search total and paging are all limited in SQL to events whose `ghl_snapshot.planner` matches them (`coordinatorScopeFilter`, `src/lib/admin/event-filters.ts`: planner email `ilike` / id `eq` / name `ilike`, the same rule as `isCurrentCoordinatorsEvent`; or() syntax characters are stripped from the values, and a coordinator with no usable identity gets a filter that matches nothing). `listAdminEventsPage` takes `coordinator` (null for managers); the page resolves it with `resolveStaffCoordinator`, so **View as** shows a manager exactly what that coordinator gets. A coordinator whose login matches no coordinator sees the same "No coordinator match" note as on Contracts. Decision taken: **strict** — unassigned events (every website inquiry until Step 3) are not on any coordinator's list; the parked coordinator-visibility plan's other screens (event page and tabs, their server actions, `/api/calendar/*`, `/api/ghl/contacts/*`, Opportunities, dashboard, calendar) are unchanged, so an event is still reachable by URL and from those screens. Tests in `tests/admin/event-filters.test.mjs`. |
| 2026-10-01 | **View as a coordinator (managers).** A **View as** menu in the desktop top bar (`ViewAsMenu`, `src/components/admin/view-as.tsx`) lists **portal logins with the Coordinator role** (`listViewAsCoordinators`, `src/lib/admin/view-as-coordinators.ts`, served by `/api/admin/view-as-users` when the menu opens — checked against `realRole`, so a manager already viewing as someone can still switch), each resolved to a GHL user by email exactly as that login's own sign-in would be; a login with no GHL match is still offered (labelled by email) since that is what it would see. Picking one posts to `startViewAsAction` (`src/app/admin/actions.ts`), which checks the real role, looks the login up again, and sets the httpOnly cookie `portal_view_as` (`{ email, ghlUserId, name }`, 8 h). The menu closes after the action resolves, not on click: closing on click unmounted the form before the browser submitted it, so nothing happened (found on first use). `getStaffUser` (`src/lib/admin/session.ts`) reads it through `resolveViewAs` (`src/lib/admin/view-as.ts`), which honours it **only when the login's real role is admin**, so the cookie can only narrow access. While it is set, `StaffUser.role` is `"coordinator"` and `user.app_metadata.role` is patched to match, so every existing `getUserRole(user)` check, `requireAdminUser`, the nav, and the API routes behave as for a coordinator with no per-page changes; `realRole` and `viewAs` are new on `StaffUser`. "My events" follows the coordinator via `resolveStaffCoordinator(staff)` (dashboard, Contracts page), replacing `resolveCurrentCoordinator(user.email)` there. **Identity is not swapped:** `user.id` and `user.email` stay the manager's, so attribution (`createdBy`, `changedBy`, note/task GHL user, snippet `user.*` tags, the signature `isSender` check, a new task's default assignee) is the manager's own. `AdminShell` shows `ViewAsBanner` on every screen size; `stopViewAsAction` and sign-out delete the cookie. `proxy.ts` still checks the real role (it only asks "is this staff"). Tests: `tests/admin/view-as.test.mjs`. |
| 2026-10-01 | **Contracts page: who sees what, checked and pinned down.** Review of the page's access rules found them already right (managers every event's contracts; coordinators only their own events', with the `?coordinator=` filter ignored for them; the PandaDoc column, and so **Approve in PandaDoc**, rendered for managers only, server-side). Two changes: (1) the scoping moved out of the page into `contractsVisibleTo` (`src/lib/admin/event-filters.ts`) with a test in `tests/admin/contract-list-filters.test.mjs` — a coordinator whose login matches no coordinator sees nothing, never everything; (2) `listAllContracts` had no paging, so past the API's max-rows (1,000) a manager's list would have been cut short without warning, and its single `.in("id", …)` events query would have outgrown the request address. It now reads contracts in pages to the exact count and events in batches of 100 ids. |
| 2026-10-01 | **Sortable columns on the Contracts page.** Every header except PandaDoc is a link that sorts the tab on screen: `?sort=contract\|date\|coordinator\|customer\|status\|amount` and `&dir=desc` (ascending is the default and stays out of the address). A click cycles first direction → reverse → no sort (`nextContractSort`; Amount starts largest-first). `sortContracts` runs after the page's own order (approvals first on Open, newest first on History), so ties keep it, and rows with an empty cell go last in either direction. Status sorts by `contractStatusGroup` in `STATUS_GROUP_ORDER` (needs approval, failed/draft, awaiting signature, viewed, signed, unpaid, declined, voided), which is what keeps each status together. The sort rides along with the filter form (hidden inputs), the tab links, Clear filters, and Refresh statuses. Sorting is in memory over the already-loaded list, like the filters. Logic in `src/lib/admin/event-filters.ts`, tests in `tests/admin/contract-list-filters.test.mjs`. |
| 2026-10-01 | **Conversations drawer is wide and two-column.** `SlideOver` gained `size` (`"default"` = `max-w-lg`, `"wide"` = `max-w-6xl`); only the conversations drawer uses `wide`, notes and tasks are unchanged. From the `lg` breakpoint the drawer body is a row: the thread scrolls on the left, and the compose area (notices, channel + subject, Insert snippet, textarea, signature + Send) is the right half, with the textarea filling the spare height (`lg:flex-1`, no manual resize). Below `lg` it stacks as before, reply box under the thread. The snippet menu opens downward at `lg` (it sits at the top of its column there) and upward when stacked. Layout only: no change to what is loaded or sent. |
| 2026-10-01 | **Drawer emails carry a font.** Snippets pass through the plain-text compose box, so `textToEmailHtml` rebuilds bare `<p>`/`<ul>` and the email fell back to the mail client's default font, unlike GHL's workflow emails. `sendConversationMessage` now wraps the body in one `<div>` with `EMAIL_BODY_STYLE` (`wrapEmailBody`, `src/lib/ghl/html-text.ts`); the `{{user.email_signature}}` tag stays outside it. The font stack is a **best match from a screenshot**, not GHL's real HTML: adjust `EMAIL_BODY_STYLE` once a workflow email's source is in hand. Bold and link text from a snippet are still lost in the compose box. `textToEmailHtml` itself is unchanged (the contract line-item editor uses it too). Test in `tests/ghl/html-text.test.mjs`. |
| 2026-10-01 | **Snippet portal link is a full address.** `{{opportunity.portal_link}}` went out from the drawer as `/e/<token>`: `events.client_portal_url` stores only the path, and the message-templates route passed it through as-is (so `textToEmailHtml` didn't link it either). The route now prefixes `PORTAL_BASE_URL` via `buildPortalUrlForOrigin`, matching what launch writes to GHL's Portal Link field. |
| 2026-09-29 | **Contract catalog picker readable.** PandaDoc catalog descriptions are HTML (`<div>`, `<p>`, `<br>`); the picker printed them raw on one unwrapped line, which stretched the panel (and the section heading field above it) far past the form. The picker now lists each item with the price over **Add** on the left and the name, category and a plain-text, wrapping description on the right (`textFromMaybeHtml`). A row's description box (`DescriptionField` in `contract-items-editor.tsx`) also shows plain text: catalog HTML is sent to PandaDoc unchanged unless edited, and an edit is sent as `textToEmailHtml` (paragraphs, `<br/>`, lists). Custom rows stay plain text. |
| 2026-09-29 | **Paying by check re-books; saving a room no longer pulls a deal back to Planning.** Found on Nora Bradley's test event: signed 9/24, a room saved at 14:38 set it back to held **and** moved GHL Booked → Planning, then a proposal snippet moved it to Proposal Sent. Clicking Paying by check did nothing, because migration `20260924130000` had stamped `rooms_booked_at` on every contract signed under the old rule, and `ghl_stage` had already run at signature. Fixes: (1) `signedContractStepsToRun` makes `ghl_stage` due whenever `reservations` is, so the first payment (PandaDoc or check) also puts the opportunity back in Booked; (2) a fresh `markContractPayingByCheck` clears `rooms_booked_at`, so the click books every room held now and re-runs the Booked move; (3) `moveOpportunityToPlanning` is forward-only (`fetchOpportunity` gained `pipelineId`/`pipelineStageId`). The `contract_paid` log message says whether the stage moved. Tests in `tests/admin/contract-signed-steps.test.mjs`. |
| 2026-09-29 | **Proposal links written to GHL.** Proposal and contract are the same document to the team, and all of them are now created in the portal, so GHL's Proposal Link stayed blank. Each contract sync now writes the first live contract's Customer View link to Proposal Link and the newest later one (an order change) to the new **Revised Proposal Link** field (§2 sync table; rules and tests: `src/lib/contracts/proposal-links.ts`, `tests/admin/proposal-links.test.mjs`). The snapshot gained `links.revisedProposal`, shown as **Revised proposal link** on the event page and **Revised proposal** in the client portal's Documents section; snippets fill `{{opportunity.revised_proposal_link}}`. The Revised Proposal Link field was created in GHL the same day (§5). Existing events pick up their links the next time one of their contracts syncs. |
| 2026-09-29 | **`{{opportunity.proposal_link}}` in snippets.** The drawer now fills it from `ghl_snapshot.links.proposal` (`SnippetMergeContext.event.proposalLink`). A coordinator had put it in a proposal snippet and it went out unfilled: the portal didn't know the tag, and GHL blanks opportunity tags on API sends. When the snapshot has no link and the event has an opportunity, the message-templates route re-syncs the event from GHL once before rendering. Test in `tests/admin/snippet-merge-tags.test.mjs`. |
| 2026-09-29 | **Coordinator colors on the Opportunities board.** Each card has a tab above it with the coordinator's name on their color, continuing as a 4px left border (unassigned: a grey "Unassigned" tab and `UNASSIGNED_COLOR` border; a GHL user no longer listed: slate). Cards are now sorted by Date of Interest, soonest first, undated last (client-side, so moved cards sort too); before, they were in GHL's search order. A legend above the grid (`CoordinatorLegend` in `pipeline-board.tsx`) shows one chip per coordinator with the stage's count, under the search and every filter except coordinator. Chips toggle the existing coordinator filter, so the stage tabs' match counts show where that coordinator's cards are. Colors are stored per GHL user in the new `coordinator_colors` table (migration `20260929100000`, §2) and shared with the Coordinator Assignments calendar, which no longer colors by list index (`coordinatorColor` and the palette left `coordinator-calendar.tsx`; the calendar reads `listGhlUsers` once and filters coordinators itself). `BoardCoordinator` gained `color`. Tests: `tests/admin/coordinator-color-rules.test.mjs`. |
| 2026-09-29 | **Move opportunities between stages from the board.** Each pipeline card has a **Move to…** button (`OpportunityStageMenu`, `src/components/admin/opportunity-stage-menu.tsx`) listing every other stage; confirming posts to the new `/api/ghl/opportunities/[opportunityId]/stage` route → `moveOpportunityStage` (§2). Drag-and-drop was ruled out: the board shows one stage tab at a time. Every stage is allowed, with a notice before confirming for Proposal Sent, Booked, and Lost (`stageMoveNotice`); Lost takes an optional reason that becomes a contact note (`lostNoteBody`). `PipelineBoard` keeps client-side overrides (`moves`, keyed by opportunity, holding only while the server still has the card in the stage it left) so the card changes tab immediately, then `router.refresh()`es. `ghlUserIdForEmail` is now exported from `follow-up-pauses.ts`. Stage guides and the **Date passed** badge now point to the move button instead of GHL. Rules and tests: `src/lib/ghl/stage-move.ts`, `tests/ghl/stage-move.test.mjs`. |
| 2026-09-25 | **Opportunities card badges.** A right-hand column of status badges on each card, in a fixed order (`buildOpportunityBadges`, `src/lib/admin/opportunity-badges.ts`, tests in `tests/admin/opportunity-badges.test.mjs`): conversation (**Client waiting** — the newest person-written message is the client's, blue under 24 h then red; **Not contacted** — a New Inquiry website inquiry over 24 h old with no person-written message; **Quiet Nd** — staff wrote last by hand, amber ≥5 days, red ≥10, selling stages only, not while paused), timing (**Event in Nd/tomorrow/today/under way** before Booked, amber ≤21 days, red ≤7; **Date passed** on open deals, using the portal's `eventEndDate` for multi-day events), intake (**Expedited**/**Phone**, moved into the column), stage age (amber past `STAGE_AGE_LIMIT_DAYS`: New Inquiry 2, Contacted 7, Planning 7, Proposal Sent 14, from the search's `lastStageChangeAt`), and the chase from GHL's *Step N … Waiting for Response* tags (§5 Chase tags). **New reply** stays and shows only without Client waiting. Who wrote last lives in the new `ghl_conversation_activity` table (migration `20260925100000`), synced from GHL's conversation list once per board view with history look-ups after the response (§2; `src/lib/ghl/conversation-activity.ts`, rules in `conversation-activity-rules.ts`, tests in `tests/ghl/conversation-activity-rules.test.mjs`). The card grid now fits columns to the width (`repeat(auto-fill, minmax(min(100%, 22rem), 1fr))`) so the badge column always leaves room for the name; `Tooltip` gained `align="end"` and `wrap`, and the pause button's tooltips hang left of it (they overflowed the page on the right-hand cards). `GhlPipelineOpportunity` gained `lastStageChangeAt` and `contactTags`; `EventFlags` gained `eventEndDate`. |
| 2026-09-24 | **PandaDoc staff links are managers-only.** Contracts are approved in PandaDoc and coordinators may not approve their own, so coordinators no longer see the staff PandaDoc link: the event page's **View in PandaDoc** (rendered only when `getUserRole` is `admin`), the event Contracts tab's **Open in PandaDoc** (`pandadocUrl` nulled server-side for coordinators, so the URL isn't in the page at all), and the Contracts page's PandaDoc column with **Approve/Open/View in PandaDoc** (`showPandaDocLinks`). Coordinators keep **Customer View**. The company history's links to archived Salesforce-era PandaDoc documents are unchanged. This hides links only: approval rights are PandaDoc's own workflow setting. |
| 2026-09-24 | **Change an event's date; multi-day events.** The event page's header date (and a new **Dates** row in Event summary) opens a dates dialog (`src/app/admin/events/[eventId]/event-dates-dialog.tsx`): first day, optional last day, and a row per reservation choosing its target day (the same day of the event by default — `defaultRoomMoves`), room, "leave on its old date", or release. It reads `GET /api/calendar/reservations` for the new window and flags conflicts against other events and the event's own rooms at their final positions; Save is blocked while any remain. Server: `changeEventDates` (§2 sync table); new `moveEventReservation` / `releaseEventReservation` in `room-calendar.ts` are scoped to the event and name the conflicting booking. `ghl_snapshot.eventEndDate` (app-only, no migration) holds a multi-day event's last day; `AdminEventListItem`, `ClientPortalEvent`, the contracts list, merge-tag context, and the assignment email carry it. Date and venue-time logic is import-free in `src/lib/dates/event-dates.ts` (`VENUE_TIME_ZONE` = America/New_York: moves keep wall-clock times across DST; `orderRoomMoves` sequences moves so an event holding the same room on consecutive days can shift without tripping the overlap constraint; swaps are reported as blocked). Tests: `tests/admin/event-dates.test.mjs`. Also: checklist due dates recompute from `due_offset_days` on any date change (`recomputeChecklistDueDates`); a GHL-side date change shifts the end date and logs `event_date_changed_in_ghl`; Room bookings groups a multi-day event's rooms by day and flags **Not an event day** with a **Move rooms** shortcut; its times are now formatted in venue time (the old `formatReservationTimes` used the server's zone, UTC on Vercel). **Add room** offers day chips for a multi-day event and posts one reservation per day, blocking a save with a known overlap; each day heading under Room bookings has its own Add room (`initialDays`). The dialog also adds rooms: an **Add a room** row (day, room, start/end; defaults to the first day without rooms, the event's first room if free then, else the first free room) and a **Same room on …** shortcut per room that copies it to the event days lacking it; rows are conflict-checked with everything else and saved held (`ChangeEventDatesInput.newRooms`, outcome `added`, failures keyed `key`). `TimeSelect` is shared from `event-room-bookings.tsx`; `venueInstant` / `venueTime` / `isVenueTime` join `event-dates.ts`. Dashboard: in-progress multi-day events count as today ("Day 2 of 3"), `listUpcomingLaunchedEvents` also matches on `eventEndDate`, and the upcoming metric counts to the last day. PandaDoc tokens: `event.date` and `Date__c` send the span for multi-day events; new `event.start_date` / `event.end_date`. Contract sub-heading boxes suggest each event day (create and edit), and **Add another group** starts with the next day. Snippet `{{opportunity.event_date}}` and `{{event.date}}` render the span. |
| 2026-09-24 | **Rooms book on the first payment, not the signature.** Migration `20260924130000` adds `event_contracts.pay_by_check_at`, `pay_by_check_by`, `rooms_booked_at`, backfilling `rooms_booked_at` for contracts already signed (their rooms booked at signature under the old rule). `signedContractStepsToRun` now leaves `reservations` out of the signature run and makes it due once `contractPaymentReceived` (PandaDoc `document.paid`, or `pay_by_check_at`) and until `rooms_booked_at` is stamped (`src/lib/contracts/shared.ts`, tests in `tests/admin/contract-signed-steps.test.mjs`). Page-load syncs (`syncEventContracts`, `syncOpenContracts`) now also re-read `document.waiting_pay` contracts so a payment is caught without the webhook; the retry sweep includes paid contracts whose rooms aren't booked. New coordinator-only **Paying by check** on the Contracts tab (`markContractPayingByCheck` / `clearContractPayingByCheck`, `setContractPayingByCheckAction`) books the rooms at once; undoing it leaves rooms alone. Logs: `contract_paid`, `contract_pay_by_check_cleared`; `contract_signed` messages say whether rooms booked. Payment notes (`contractPaymentLabel`) on the event page's Contracts line, the dashboard's recently signed list, and the Contracts page; dashboard state `check_pending` ("Signed, check pending"). **Refresh status** shows on signed-unpaid contracts. The portal's thank-you says rooms are confirmed once the first payment is received (`ClientContract.paymentReceived`). The GHL opportunity still moves to Booked at signature. |
| 2026-09-24 | **Email signatures from GHL.** Drawer emails end with GHL's `{{user.email_signature}}` tag (`appendEmailSignature` in `src/lib/ghl/snippet-merge-tags.ts`, applied by `sendConversationMessage` when `includeSignature` is set; never twice if the message already has the tag). The conversations route sets it unless the POST body says `includeSignature: false`, and skips contacts with nobody assigned; the integration log records `signature` on email sends. The message-templates route returns `signer` (`{ name, isSender }`, from the contact's `assignedTo`) so the checkbox beside Send names whose signature it is. `findUnfilledMergeTags` no longer flags the signature tag. The two test sends behind it (§5 Email signatures) also showed that GHL does merge-render API sends — contact tags from the contact, `user.*` from the contact's assigned user — correcting the 2026-09-21 note below; opportunity tags still go out blank. Tests in `tests/admin/snippet-merge-tags.test.mjs`. |
| 2026-09-24 | **Review follow-ups (Greptile on PR #1).** Signed-contract runs now hold a lease (`signed_actions_running_until`, migration `20260924120000`) instead of an `updated_at` check, which let a sync that wrote the row first claim a run already in progress. Reply "seen" is the time the conversation was read (captured before the GHL call) and only moves forward; the card's flag clears after the drawer loads, not on click. `listUpcomingLaunchedEvents` pages by exact count past the API's max-rows. `vendorFetch` re-wraps response bodies so a timeout while reading one reports "… did not finish responding within Ns" (tests in `tests/http/vendor-fetch.test.mjs`). |
| 2026-09-24 | **Audit fixes (security, reliability, scale).** From the 2026-09-23 read-only audit's "fix first" list. (1) **Staff access is granted, not assumed:** `getUserRole` (`src/lib/admin/roles.ts`) returns null for an account without an `admin`/`coordinator` role or an anonymous session; proxy, login, and every page/action/API route check through the new `src/lib/admin/session.ts` (`getStaffUser` is `cache()`d per request; the calendar-api guard, which only checked sign-in, is now `requireStaffApiUser`). Admin → Users shows role-less accounts as **No access** with a required role picker. Supabase public sign-up was found enabled; turn it off in the dashboard. (2) **Rich text is sanitized** (`src/lib/html/sanitize.ts`, `sanitize-html`): schedule notes and checklist FAQ HTML on every save and load — formatting, lists, links (new tab, noopener) and https/data-URL images kept; styles, classes, scripts, handlers, iframes and forms removed; output matches the browser's serialization so untouched notes don't look edited. Tests: `tests/html/sanitize.test.mjs`. (3) **Timeouts and 429 retries** on every vendor call (`vendorFetch`, §2); `updateGhlOpportunity` returns a failure instead of throwing. Tests: `tests/http/vendor-fetch.test.mjs`. (4) **Signed-contract steps retry** (§3): migration `20260924100000` adds `signed_actions_pending` / `signed_actions_attempts` and queues `signed_pdf` for signed contracts whose PDF never archived; any signed contract with no PDF on file counts as having that step left (`signedContractStepsToRun`); Contracts tab shows **Still to do**; the PandaDoc webhook answers 500 on a failed document. Tests: `tests/admin/contract-signed-steps.test.mjs`. (5) **New reply flags replace the badge sweep:** the pipeline's background note/task sweep (up to 120 GHL calls a view, over GHL's burst limit) is gone; a GHL Customer Replied workflow (§5) posts to `/api/ghl/replies` (migration `20260924110000`, table `ghl_contact_replies`, `src/lib/ghl/replies.ts`, rules in `reply-flags.ts`, tests `tests/ghl/reply-flags.test.mjs`); cards show **New reply** and a dot on the conversations button, stage tabs a red dot; opening the drawer clears it. (6) **No more 50-event cap:** `listAdminEvents` is gone. The Events page pages 50 at a time with filter, search (event name, type, coordinator) and tab counts in SQL (`listAdminEventsPage`, `?page=`); the dashboard reads every upcoming launched event (`listUpcomingLaunchedEvents`, served by `events_status_event_date_idx`) plus the events its lists point at (`listAdminEventsByIds`). |
| 2026-09-23 | **Coordinator assignment also sets the GHL contact owner.** `assignOpportunityCoordinator` (`src/lib/ghl/opportunity-sync.ts`) now follows a successful opportunity `assignedTo` write with `assignContactUser(contactId, ghlUserId)` (`src/lib/ghl/contacts.ts`, `PUT /contacts/{id}`) on the event's `ghl_contact_id`, so every portal path (reservation modal, event page reassign, phone intake) keeps the contact's Assigned To in step with the coordinator. Logged as `contact_assign_coordinator` (warning when the event has no contact id; an error there doesn't undo the opportunity assignment). `GhlContactSummary` gained `assignedTo`. One-time catch-up for existing contacts: `scripts/backfill-contact-assignments.ts` (§5), run in production the same day. Planner rules in `src/lib/ghl/contact-assignment.ts`, tests in `tests/ghl/contact-assignment.test.mjs`. |
| 2026-09-22 | **Proposal snippets move the opportunity to Proposal Sent.** After a successful drawer send with a snippet named "…proposal…", `sendConversationMessage` calls `moveOpportunityToProposalSent` (`opportunity-sync.ts`): opportunity from the new `opportunityId` the pipeline card passes to the drawer, else the event's `ghl_opportunity_id`; GETs it, checks the contact, resolves the Proposal Sent stage by name from `fetchConfiguredPipeline`, and only moves forward (`shouldMoveToProposalSent`). Rules and tests: `src/lib/ghl/proposal-sent.ts`, `tests/ghl/proposal-sent.test.mjs`. Stage guide no longer tells coordinators to move it in GHL (§5). |
| 2026-09-22 | **EC Welcome snippets start the Step 3 chase.** The drawer tracks which GHL snippets were inserted into the message (cleared when the box is emptied or sent) and posts their names; the route passes `snippetNames` to `sendConversationMessage`, which after a successful send adds `coordinator-intro-sent` to the contact when any name contains "EC Welcome" / "Event Coordinator Welcome" (`src/lib/ghl/coordinator-intro.ts`, tests in `tests/ghl/coordinator-intro.test.mjs`), logged as `coordinator_intro_tag`. The pause feature's tag write moved to a shared `setContactTag(contactId, tag, present)` in `src/lib/ghl/contact-tags.ts`. GHL workflow already retriggered on the tag by Cathy (§5). |
| 2026-09-22 | **Contracts page** (`/admin/contracts`, nav under Events). All `event_contracts` across events (`listAllContracts`, two queries: contracts + their events' snapshots) in Open / History tabs (`contractTab`: draft/creating/approval/sent/viewed/error are open), sorted approvals-first so the manager's only manual step is on top, each row linking straight into the PandaDoc document (`pandaDocDocumentUrl`) — approval stays in PandaDoc because a coordinator must not approve their own contract, so the document owner is left as the API user. GET-form filters: search (contract/event/customer/coordinator), coordinator (managers; "My events" via `resolveCurrentCoordinator`, now in `src/lib/admin/current-coordinator.ts` and shared with the dashboard), status group (`CONTRACT_STATUS_GROUPS`, per tab), event date. Coordinators are scoped to their own events (`isCurrentCoordinatorsEvent`) before filtering; a login with no coordinator match sees an explanation. Statuses: `syncOpenContracts(limit)` re-reads the least-recently-updated open contracts from PandaDoc — 25 in `after()` on every load, 60 synchronously on **Refresh statuses** (`?refresh=1`) — and re-sums event value where a status changed. Filter logic in `event-filters.ts` (contracts section), tests in `tests/admin/contract-list-filters.test.mjs`. Dollar amounts manager-only. |
| 2026-09-22 | **Snippet lists survive the drawer.** GHL's editor emits `<li><p>…</p></li>`, so `htmlToText` was producing a blank paragraph per bullet and no marker, and the send path wrapped each in its own `<p>`. `htmlToText` (`src/lib/ghl/html-text.ts`) now unwraps those, prefixes `<li>` with `•` (numbers `<ol>` items), keeps link addresses as `text (url)`, puts table cells on their own lines, and trims nbsp-only lines. New `textToEmailHtml` (used by `sendConversationMessage`) is its inverse: bullet/`-`/`*` lines → `<ul>`, `1.` lines → `<ol>`, bare URLs linked, text escaped (it wasn't before). Inbound emails, notes, and tasks in the drawers get the same bullet rendering. Tests: `tests/ghl/html-text.test.mjs`. |
| 2026-09-22 | Opportunities cards title with the **Group/Event Name** field (fallbacks: Company/Organization Name, then opportunity name) and show the company on its own line under the contact. GHL names a form inquiry's opportunity after the contact, so cards were showing the contact's name twice; lines identical to the title are omitted. Search matches group and company names too. |
| 2026-09-22 | Manual: added **Adding a new coordinator** under section 1 (GHL Settings → Staff with the User role, permissions copied from Sarah; portal login under Admin → Users with the matching email). The dropdown filter behind it is `listGhlCoordinatorUsers` (`role === "user"`). |
| 2026-09-22 | **Coordinator assignment email.** Assigning a coordinator anywhere in the portal (reservation modal, event page reassign, phone intake) now emails them through Mailgun with the event name, date, type, contact, guest count, who assigned them, and a link to the admin event page. Hooked into `assignOpportunityCoordinator` (`src/lib/ghl/opportunity-sync.ts`), which every path already uses: after the GHL write succeeds it schedules `notifyCoordinatorAssigned` (`src/lib/email/notify-coordinator-assigned.ts`) with Next's `after()` so the save isn't slowed. Skipped silently when the coordinator is unchanged (`ghl_snapshot.planner.id` before the write) or when the assigner's login email is the coordinator's GHL email; logged as a `coordinator_assigned_email` warning when the GHL user has no email or Mailgun isn't configured, error on a failed send, success otherwise. Template in `src/lib/email/coordinator-assigned.ts` (`tests/email/coordinator-assigned.test.mjs`). Needs `MAILGUN_API_KEY`, `MAILGUN_DOMAIN`, `EMAIL_FROM` in production (see §4). |
| 2026-09-22 | **Opportunities cards: original-inquiry pop-up and tooltips.** A form icon on each card opens a modal with the inquiry as recorded on the opportunity's custom fields (contact, company, group name, inquiry type, location, date of interest, guests, activity interest, the five quick questions, message) plus the submission time (`createdAt`) and source (form vs phone, from `eventFlags`). Read in the same search sweep as the cards — `searchPipelineOpportunities` now returns `inquiry: OpportunityInquiry`; no per-card calls. `INQUIRY_FIELD_IDS` moved to the import-free `src/lib/ghl/inquiry-fields.ts` (re-exported from `phone-inquiries.ts`) so the reader can use it without a cycle; `findFieldText` in `field-values.ts` joins checkbox arrays. New `Tooltip` primitive (`src/components/ui/tooltip.tsx`, CSS hover/focus) replaces the native `title` on the conversations, notes, tasks, pause, and Paused/Resume controls everywhere they appear. |
| 2026-09-22 | **Contract name default.** A new contract's name starts as `MM-DD-YYYY - Group name - Contact name` (event date, event name, primary contact; missing pieces skipped) instead of `<event> — Event Contract`. `defaultContractName` in `src/lib/contracts/shared.ts`, computed on the Contracts page and passed down as `defaultName`. |
| 2026-09-22 | **Dashboard filters + contracts switch.** The dashboard takes the same filter row as the pipeline (shared `EventFilterFields` component, `src/components/admin/event-filter-fields.tsx`) with a **My events** option that matches the signed-in user by coordinator email, GHL user id, or name (`resolveCurrentCoordinator`; hidden when the login has no email). Coordinator values on the dashboard are names (what `ghl_snapshot.planner` reliably holds), not GHL ids. Filters ride in the URL and scope vendor submissions, upcoming events, both contract lists, and paused follow-ups (a pause with no portal event is hidden while filtering); the metric tiles stay portal-wide. `?contracts=all` widens Needs attention from the three-week window to every upcoming launched event the deadline rules would flag. `AdminEventListItem` gained `coordinatorEmail`, `coordinatorGhlUserId`, `numberOfGuests` (moved up from the detail type). Filter logic merged into `src/lib/admin/event-filters.ts` (one module because the test runner can't resolve an extension-less relative import between two `.ts` files); tests in `tests/admin/event-filters.test.mjs` and `tests/admin/dashboard-filters.test.mjs`. Note: `listAdminEvents` still returns the 50 most recently created events, so All upcoming is bounded by that. |
| 2026-09-22 | **Opportunities → Pipeline filters.** A filter row under the stage tabs narrows the cards by coordinator (GHL `assignedTo`, plus Unassigned), group size (Number of Guests between an inclusive min and/or max; whole numbers only), event date (Date of Interest from/to, undated cards never match), and group type (Inquiry Type, case-insensitive). `searchPipelineOpportunities` now reads Number of Guests and Inquiry Type by field id into `guestCount` / `inquiryType`; the dropdowns list only coordinators with an open opportunity and the Inquiry Types actually present. Filters combine with the search box, the stage tabs show per-stage match counts while any is active, and the choices ride in the URL (`?coordinator=&min_guests=&max_guests=&from=&to=&type=`) alongside `?q=` and `?stage=`. Parsing/matching is import-free in `src/lib/admin/event-filters.ts` (`tests/admin/event-filters.test.mjs`). Cards now show guest count and group type. |
| 2026-09-21 | **Snippets fill event merge tags.** Emails were going out with blanks ("My name is ,", "your proposal for on ,") because messages sent through the Conversations API aren't merge-rendered by GHL, and the app only filled `contact.*` and `user.*`. The snippet route now takes `?eventId=` (the event page passes its id; Opportunities cards pass the card's portal event id from `eventFlags`) and fills `{{opportunity.assigned_to}}` (event coordinator, `ghl_snapshot.planner`), `{{opportunity.groupevent_name}}` / `{{opportunity.name}}`, `{{opportunity.event_date}}` (long form), and `{{opportunity.portal_link}}` (`events.client_portal_url`, so only after launch). `{{user.*}}` falls back to the event's coordinator when the signed-in login has no GHL user match. Rendering moved to the import-free `src/lib/ghl/snippet-merge-tags.ts` (tested in `tests/admin/snippet-merge-tags.test.mjs`). The drawer lists any `{{…}}` still in the subject/body in an amber warning above Send, since GHL sends leftovers as blanks. |
| 2026-09-21 | **Fix: client email replies never showed in the conversations drawer.** Replies were arriving in GHL all along (outbound mail goes out from `reply@lc.whitewater.org`, GHL's LC Email dedicated domain, whose MX points at GHL's Mailgun — not the client's `mg.whitewater.org` account). GHL folds an email thread into **one** message row whose `body` is the first email's and whose `meta.email.messageIds` lists every email, so the drawer showed a single bubble with the coordinator's own text. `listConversationMessages` now expands any row with more than one id via `GET /conversations/messages/email/{id}` (last 20 per thread, falls back to the collapsed row on a failed fetch) into one message per email with its real direction, and `stripQuotedReply` (`src/lib/ghl/html-text.ts`) drops the quoted history so only the newly typed text shows. Reply threading still uses the newest email id. |
| 2026-09-20 | **Production moved to `groupsales.whitewater.org`.** Domain added in Vercel (CNAME in the whitewater.org zone), and `whitewater-client-event-portal.vercel.app` now 308-redirects to it, so links already sent keep working. Not to be confused with GHL's *Client Portal → Domain Setup* screen: that sets the address of GHL's own clientclub.net portal and must not be given this subdomain. `lc.whitewater.org` (GHL's dedicated email sending domain) is unrelated to the app host. `docs/domain-cutover.md` carries the real domain and what is still open. |
| 2026-09-17 | **Contracts: PandaDoc catalog, tables by tax treatment, option checkboxes.** The contract form now mirrors the chosen template's pricing tables (grouped under each table's heading, read live from template details) instead of one flat item list. Rows come from the PandaDoc product catalog (new `src/lib/pandadoc/catalog.ts`, API v2; name and price locked and re-read server-side on every save) or are typed as custom rows. Each table's taxes and fees stay PandaDoc's — Food & Beverage = 22% service fee + 9.25% tax — so the form shows subtotals and the card shows PandaDoc's total. Sub-headings (pricing-table sections) carry the event day, prefilled from the event date, one per day for multi-day events, because table headings can't be set by API. Menu-style tables (EA education programs) render as checkboxes the coordinator ticks before sending. Payload switched to `data_merge: false` with standard keys, which removed the try-the-next-table fallback. `line_items` JSON gained `table`, `table_heading`, `section`, `catalog_item_id`, `sku`, `optional`, `selected` (no migration; old rows still load). Draft-table logic lives in `src/lib/contracts/draft-tables.ts` with tests. Verified against the sandbox with three draft documents (create, edit, clearing a table, renamed-column template). |
| 2026-09-17 | **Admin role shown as "Manager".** Admin → Users (role badge, dropdown, messages), the event page's Value hint, and the manual now say Manager. Display only: the stored `app_metadata.role` value, `requireAdmin`/`role === "admin"` checks, `/admin` URLs, and the "Admin" section in the dock are unchanged. |
| 2026-09-17 | **"Planner" renamed to "Coordinator" everywhere.** The non-admin role is now `coordinator` (Admin → Users shows Manager / Coordinator); all screens, the manual, merge-tag menu (`{{coordinator.name/email/phone}}`), code identifiers, and the Coordinator Assignments URL params (`?coordinator=` / `?coordinators=`) follow. `resolveRole` treats anything that isn't `admin` as a coordinator, so users whose Supabase `app_metadata.role` still says `planner` need no migration. Four stored/wire names deliberately keep the old word: the `ghl_snapshot.planner` JSON key on existing event rows, the `planner` key in the create-draft-event payload (the parser accepts `coordinator` or `planner`), and `{{planner.*}}` merge tags in already-saved templates (aliased to the coordinator tags, hidden from the menu), and the PandaDoc document tokens, which are sent under both `coordinator.*` and `planner.*` so existing PandaDoc templates keep filling. |
| 2026-09-17 | **Event summary contracts: two links.** Each contract line now shows the name as text plus **View in PandaDoc** (staff app link) and **Customer View** — the recipient's `shared_link` from PandaDoc's document details (`app.pandadoc.com/document/v2?token=…`, public, no login). `syncContractFromPandaDoc` stores it in `event_contracts.pandadoc_shared_link` (migration `20260917120000`), matching the recipient by email; PandaDoc issues it only once the document is sent and a re-send can change it, so every sync overwrites it (null while draft/awaiting approval). Existing rows were backfilled once. The link acts as the customer (marks viewed, can sign), so it is **copy-only** (`CopyableValue` with a `label`, "Copied!" pill) rather than an anchor — staff opening it would distort PandaDoc's view analytics. Staff-only surface, never rendered in the portal. Status label "Viewed by client" → "Viewed by customer". |
| 2026-09-17 | **Booking history links to PandaDoc contracts.** Their Salesforce org runs the PandaDoc managed package, so every document is a `pandadoc__PandaDocDocument__c` row tied to its Opportunity with the PandaDoc UUID. New staging table `sf_pandadoc_documents` (migration `20260917100000`, pull `--only=documents`, `sf_pull_runs.sf_object = 'pandadoc_document'`); first pull staged 6,293 documents (6,240 on an opportunity, 677 deleted in PandaDoc, 2019 → today). Company detail → Booking history lists each opportunity's documents (template name, status, admin-only total) as links into the PandaDoc app. The package's stored webhook JSON is parsed for total/sent/completed and not kept — it contains tokenized signer links. |
| 2026-09-15 | `docs/domain-cutover.md`: checklist for moving production to a whitewater.org subdomain (DNS + Vercel domain, `PORTAL_BASE_URL`, the GHL webhook action URL, PandaDoc webhook, Portal Link fields, sign-in again). Audit found no host hardcoded in code; absolute URLs come from the request host or `PORTAL_BASE_URL`. |
| 2026-09-15 | **Inquiry webhook: rejected deliveries logged, contact-id fallback.** A test submission created the GHL opportunity but no draft appeared and the integration log had no row for it — the route returned 401/400 before logging anything, so a GHL-side miss and an app-side rejection looked identical. Every rejected delivery now logs `inquiry_webhook_rejected` with the HTTP status and a summary of the received fields. A delivery whose `ghl_opportunity_id` merge field is empty is resolved from `ghl_contact_id` (the contact's newest open opportunity in the pipeline, `findNewestOpenOpportunityIdForContact`); the GHL webhook action should send `{{contact.id}}` alongside `{{opportunity.id}}`. Missing drafts are still recoverable from the New inquiry backfill list. |
| 2026-09-15 | **Docs split into two audiences.** `docs/manual.md` is the coordinator-facing user guide (roles, lifecycle how-to, screen guide, contracts, troubleshooting — no code paths, env vars, or history) and is the only doc the in-app Manual page renders. `docs/ecosystem-manual.md` became this file, `docs/developer-notes.md`: big picture, data/sync reference, PandaDoc internals, configuration, GHL-side setup (inquiry webhook action, scopes, pause checklist), and the changelog — six 2026-09-09 changelog rows that had been pasted into the section-1 table are back where they belong. `§4`/`§6` pointers in code comments now read `developer-notes.md §2`/`§4`; AGENTS.md describes both docs. |
| 2026-09-15 | **Manual in the app**: `/admin/manual` renders the user guide from the repo's `docs/` folder with `marked`, heading anchors, an "On this page" list, and doc-to-doc links rewritten to in-app routes (`src/lib/admin/manual.ts`, allowlisted docs only). A **?** icon beside the theme switch opens it in a new tab. `outputFileTracingIncludes` ships the Markdown with the Vercel function. |
| 2026-09-15 | Inquiry webhook made self-sufficient: a delivery carrying only `ghl_opportunity_id` now works — the location defaults to `GHL_LOCATION_ID` and the contact, event name, inquiry type and date of interest are read from GHL (same reader as the New inquiry backfill, `buildInquiryPayloadFromOpportunity`); fields GHL sends still win. Reason: website form submissions were reaching GHL but no draft events appeared — the workflow webhook had never reached the app (no public URL). Step 1 now documents the GHL webhook action setup and the tunnel option for local testing. |
| 2026-09-11 | Opportunities → Pipeline search: a box beside the stage tabs filters the current stage's tiles as you type (name, contact, email, phone, coordinator; highlighted matches, non-matches hidden), stage tabs switch to per-stage match counts while a term is active, empty results link to the stages that do match, and `?q=` keeps the term across stage switches. The tabs + grid moved into a client component (`pipeline-board.tsx`); data loading stays server-side. |
| 2026-09-11 | New inquiry page (`/admin/inquiries/new`): phone intake that creates the GHL contact (upsert, `inquiry-phone` tag) and opportunity (New Inquiry, web-form custom fields, coordinator) then the draft event directly, with a duplicate-opportunity guard; **Expedited** fast track (auto-ticked inside 14 days; needs email + coordinator; lands on the event page with the room-hold modal open) stored as `events.expedited` with `events.inquiry_source`; Expedited badges on event page, Events list, Opportunities cards, dashboard; expedited contract rule (unsigned inside 3 days / unpaid inside 1). Same page backfills draft events for GHL opportunities the webhook never delivered. "New inquiry" buttons on Opportunities and Events. |
| 2026-09-11 | Follow-ups pause: a pause switch on Opportunities cards, in the conversations drawer, and on the event page's contact card adds the `follow-ups-paused` tag to the GHL contact (which the chase workflows check before each send — see the section 5 checklist), writes a GHL note with who/why, and records the pause in the new `follow_up_pauses` table. Amber Paused badge + Resume. Lifted on contract signature (Booked), by the dashboard's reconcile pass when GHL shows the deal Booked/Lost/won/lost, or manually — never by a timer. New dashboard section **Paused follow-ups** lists contacts paused over 14 days with a Resume control. API: `GET`/`POST /api/ghl/contacts/[contactId]/follow-ups`. |
| 2026-09-11 | Opportunities → Pipeline: each stage tab now shows a two-column stage guide ("What's happened" / "What to do next") between the header and the cards, describing the automatic steps and the coordinator's next move for New Inquiry, Contacted, Planning, Proposal Sent, Booked, Lost, and Other. Keyed by GHL stage name (`STAGE_GUIDES`). |
| 2026-09-11 | Conversations drawer: the Email/SMS picker now defaults to the channel of the contact's most recent inbound message (first load only; DND still wins), and every thread message shows an envelope/phone/bubble icon for its channel. |
| 2026-09-11 | Conversations drawer honors GHL Do Not Disturb: the contact's `dnd` / `dndSettings` are read with the thread (`GET …/conversations` now returns `dnd`), a DND channel is removed from the Email/SMS picker with an explanatory notice (all-channel DND blocks sending entirely), and `POST …/conversations` refuses a DND channel with a 409. `GhlContactSummary` gained `dnd`. |
| 2026-09-11 | Coordinator Assignments gained a month calendar (now the default view) at the client's request: every coordinator's events on one grid, color per coordinator (the Room Calendar still colors by room), legend chips that filter by coordinator and show monthly counts, month arrows + Today, multi-day events on each day they cover. A day shows one chip per event rather than one per room; clicking opens an event summary pop-up (all rooms with times and held/booked status, "Open event" link top right for event-linked reservations), so a four-room booking is one tile. Chips fade only when every room is held. URL-driven (`?month=&coordinators=`), no client state. The original coordinator columns remain behind a Calendar/Columns toggle (`?view=columns`). |
| 2026-09-11 | Opportunities → Pipeline redesigned from a column-per-stage board to stage tabs: a row of stage tabs with counts (and the stage total for admins) above a full-width card grid for the selected stage (`?stage=<id>`, first stage by default, "Other" for orphaned stages). No more sideways scrolling or long narrow columns in season. Badge reads cover just the visible stage; the stale sweep still covers the whole pipeline. |
| 2026-09-11 | Removed "Use email template" from the conversations drawer: GHL email-builder templates are marketing designs, not customer correspondence. The drawer now only offers "Insert snippet"; the `emailTemplateId` send path, the `/emails/builder` read, and the `emails/builder.readonly` scope requirement are gone. |
| 2026-09-11 | Fix: "Insert snippet" in the conversations drawer showed no snippets. The GHL `/locations/{id}/templates` read was passing `originId=<location id>`, which GHL treats as a filter on the snippet's origin record and answered with an empty list; the parameter is dropped. Snippet merge tags also gained `{{contact.company_name}}` (used in every email snippet's subject), read from the GHL contact's company name. |
| 2026-09-09 | Client portal restyled to match the admin's light look (same tokens via a `data-theme="light"` layout scope: neutral grays, green primary buttons, red Whitewater mark, small radii, no shadows, mono labels and bordered status chips). No workflow changes. |
| 2026-09-09 | Dashboard rebuilt around daily work: vendor submissions needing approval, today's and this week's events, recently signed contracts, and a red "Needs attention" list of events within three weeks lacking a signed contract (two weeks for unpaid). The old attention/upcoming lists are gone; the metric tiles stay. |
| 2026-09-09 | End-to-end sandbox signing verified from the portal. PandaDoc templates carry a payment step: signed-but-unpaid documents (`document.waiting_pay`) now count as **Signed** in the app so the signed side effects run on signature, not payment. |
| 2026-09-09 | Event **Value** now equals the sum of the event's PandaDoc contracts (recomputed on contract create/edit/status change, mirrored to GHL `monetaryValue`). Contracts tab picks the template's pricing table with a visible Price column and uses each column's merge name (EA Group's option menu and Final Payment's renamed keys both broke the first attempt). Live check after Austin approved a doc in PandaDoc: it moved straight to *sent*. |
| 2026-09-09 | Contracts: **Edit** for unsigned contracts (same PandaDoc document moved to draft, updated, re-sent; `revision`, `revised_at`, `revised_by` columns; `contract_update` log; portal shows "Updated …" and handles a session ended by an edit). New **approval** status for templates with a PandaDoc approval workflow — portal shows *Being finalized* without a sign button; after approval in PandaDoc the sync sends it automatically (`contract_approved` log). First live verification against the sandbox API key: create/update/re-send work; pricing table rows now use PandaDoc's `Name`/`Description`/`Price`/`QTY` keys (lowercase was rejected); Salesforce-style tokens (`Client.*`, `Account.Name`, `Date__c`) filled so the existing Whitewater templates work; sandbox can only send to workspace members. Webhook and end-to-end signing still unverified (needs an approved doc + public URL). |
| 2026-09-09 | Admin restyle toward a developer-tool look (Supabase-inspired): neutral gray palette in all three themes with one green brand accent for primary actions and positive status, 4–8px radii, hairline borders and no panel shadows, and a mono uppercase label style (`type-label`) for eyebrows, table headers, metric labels and status chips. The sidebar is now a rail (icons-only when collapsed) and a new desktop top bar carries the breadcrumb, a `development` tag on local builds, the theme switch, the signed-in email and sign out (they left the sidebar footer; the mobile drawer still has them). Dashboard metric tiles gained icons. Login and reset-password screens follow the admin theme. Client portal untouched apart from the shared button/badge shapes. Tokens live in `src/app/globals.css`. |
| 2026-09-08 | PandaDoc contracts: new **Contracts** tab on the admin event page (create from a PandaDoc template with description/terms, line items + prices, recipient; full history with status, totals, PandaDoc link, signed PDF, refresh) and a **Contracts** card in the client portal with embedded PandaDoc signing. New `event_contracts` table, `src/lib/pandadoc/*` client, `src/lib/admin/contracts.ts`, `/api/pandadoc/webhook` (signed), `/api/portal/[token]/contracts/[id]` (session/complete). On signature: held reservations → booked, GHL opportunity → Booked (`GHL_BOOKED_STAGE_ID`, new `moveOpportunityToBooked`), signed PDF archived to Storage, `contract_signed` integration log. Event summary lists contracts under Portal URL. Built before the PandaDoc API key existed — unverified against the live API. |
| 2026-09-08 | Conversations drawer (event page + Opportunities cards) gained GHL snippets and email templates: "Insert snippet" pastes a GHL Snippet for the current channel into the reply box with contact/user merge tags pre-filled server-side (`src/lib/ghl/message-templates.ts`, new `/api/ghl/contacts/[contactId]/message-templates` route, 5-minute cache); "Use email template" sends a GHL email-builder template by id (`templateId` on the Conversations send, `emailTemplateId` in the POST body) so GHL renders the design. Needs the `locations/templates.readonly` and `emails/builder.readonly` scopes on the Private Integration — each menu reports its own scope error. |
| 2026-08-31 | Primary contact on the event: page-load sync now also pulls the GHL contact's name/email/phone into `ghl_snapshot.contact`, shown at the top of the Event facilitator card. New conversations drawer (speech-bubble button): full GHL email/SMS history for the contact, read live via the Conversations API, with reply-from-the-app (sends through GHL, threads into the same conversation; needs the Private Integration's write-conversations scope). New `/api/events/[eventId]/conversations` route backs it. Notes drawer beside it (notepad button + red note-count badge): reads the contact's GHL notes live and adds new ones to GHL, attributed to the GHL user matching the coordinator's email (`/api/events/[eventId]/notes`). Tasks drawer completes the trio: read, create, and check off the contact's GHL tasks like GHL natively does; badge counts open tasks. The drawer trio also sits on every Opportunities board card, backed by contact-keyed routes (`/api/ghl/contacts/[contactId]/conversations`, `/notes`, `/tasks`) shared with the event page. |
| 2026-08-31 | Salesforce staging expanded to Accounts (`sf_accounts`) and Opportunities (`sf_opportunities`) per client request; `sf_pull_runs` is per-object (`sf_object`, `records_seen`/`records_upserted`). These tables double as the permanent pre-GHL booking-history archive; no plan to push them wholesale into GHL. |
| 2026-08-31 | Reports gained a "Booked business" section: won events / won value / top companies from the Salesforce archive, on the same timeframe filter (`sf_booked_business_report` SQL function). Salesforce stopped carrying dollar amounts ~Oct 2024 (proposals moved to PandaDoc), so recent won events report $0 — the section says so. GHL cutover checklist started in roadmap.md. |
| 2026-08-31 | Event facilitator workflow: new Facilitator card on the admin event page and client portal (client submissions flagged needs review), synced to three new GHL opportunity fields (`facilitator_name/email/phone`) plus a `facilitator`-tagged GHL contact upsert so staff can message them from Conversations. App-authoritative — GHL never writes facilitator info back. Default checklist template gained a "Provide your event facilitator's contact info" section; `facilitator.*` merge tags added. Both cards have a "Same as current contact" checkbox that copies the primary GHL contact's details on save (no tagged-contact upsert in that case). |
| 2026-08-31 | Companies "Last event" fixed to mean the most recent PAST won event — it previously took max over all won opportunities, so future bookings (real "Booked" 2027 events, not bad data) displayed as the last event. The view now also exposes `next_event_date` (soonest upcoming won event): shown as a "Next event" stat on company pages and as a green "Next …" fallback in the directory list when a company has no past events yet. |
| 2026-08-31 | New Companies directory (`/admin/companies`, in the sales nav group): searchable company list + per-company detail (contacts, full booking history, duplicate-name callout). Booking stats computed live from `sf_opportunities` via the `sf_company_directory` view — "Booked" stage = won/upcoming, "Event Occured" = won/past; the Salesforce roll-ups only counted "Booked". Won value and per-opportunity amounts are admin-only. |
| 2026-08-14 | Salesforce → GHL contact migration staging: read-only Salesforce pulls into `sf_contacts` via `scripts/sf-pull.ts`, new `SALESFORCE_*` env vars. Review screen and GHL push still to come. |
| 2026-08-11 | Initial manual. Covers inquiry→launch lifecycle, coordinator reassignment on the event page, staff-coordinator-only pickers, and the new Opportunities page (pipeline board + Won tab). |
