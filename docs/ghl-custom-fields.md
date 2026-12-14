# GHL custom fields the portal depends on

_Last updated: 2026-12-08. Living log — add a row whenever the app starts
reading or writing a GHL field, and create the field in GHL before shipping
the feature that needs it._

Location: `RVMKYLK9bHGpCQQPX4TM` · Pipeline: **Event Sales**
(`LAMLAzgpZbZgTwBtUR1A`) · Planning stage:
`2200d2ab-ac2e-4ef4-a20e-d8bb982edd7f`

## Opportunity fields in use (already created)

> **Phone inquiries (portal → GHL):** the New inquiry page writes the web
> form's fields onto the opportunity it creates — Inquiry Type, Group/Event
> Name, Company/Organization Name (`BurRW64PbpWhzSd8M3To`), Number of
> Guests, Location (`r8hIpkhPXXCqxW2jRWRY`), Activity Interest
> (`PPoj8o6YqJepvZ0tWb7K`), Message (`qkRcSQCMM154RyxMY7qk`), Catering
> (`40ZnHRqKXvMWJdKfwRgo`), Venue Rental (`gEXbzg2PVYwZz8atUvOa`), Visited
> Prior (`0IJUpiCD9Kc9VM79SVBk`), Date Flexibility (`5pycOyTRrNdm9WtZX6G1`),
> Accommodation Interest (`pZkLs15V95Zm4KDgXM5T`), and Date of Interest.
> Ids live in `INQUIRY_FIELD_IDS` (`src/lib/ghl/inquiry-fields.ts`). The
> Opportunities pipeline **reads** all of them (by id) with every open
> opportunity for the card's original-inquiry pop-up.


| Field | Field ID | Key | How the portal uses it |
| --- | --- | --- | --- |
| Event Planning App ID | `IDk5IeH17B5bpEqcHvkK` | `opportunity.event_planning_app_id` | App **writes** the portal event id here after the inquiry webhook creates the event (`GHL_OPPORTUNITY_EVENT_FIELD_ID`). |
| Date of Interest | `EMDW0kB1fSuaq8Lixzpq` | `opportunity.date_of_interest` | **Two-way.** App **reads** it (by key) on event-page auto-sync as the event's first day, and live (`GHL_DATE_OF_INTEREST_FIELD_ID`) for the calendar's event list, where the reservation modal auto-fills the booking date from it. App **writes** it (by key, falling back to the env id) when a coordinator changes the event's date on the event page, then reads the opportunity back to confirm; a failed write cancels the change. A multi-day event's last day is app-only (`ghl_snapshot.eventEndDate`). Mapping it into the webhook as `event.date` remains a useful fallback. |
| Group/Event Name | `Yz2CcYRaCRvjHK3FlekO` | `opportunity.groupevent_name` | **Read** (by key) when the admin event page auto-syncs from GHL; becomes the portal event name. Also map into the webhook as `event.name`. |
| Inquiry Type | `STQPdRrIfVqX3Sbqleew` | `opportunity.inquiry_type` | **Read** (by key) on event-page auto-sync as the event type; **read** (by id) with every open opportunity for the Opportunities pipeline's group-type filter and card line. Also map into the webhook as `event.type`. |
| Portal Link | `qV1K4voPyXZt2O5UiRBT` | `opportunity.portal_link` | App **writes** the absolute client portal URL (`PORTAL_BASE_URL` + path) when the coordinator prepares the portal launch (`GHL_PORTAL_LINK_FIELD_ID`), so GHL workflows can email/SMS the link. Blanked again when the event is deleted. |
| Number of Guests | `WxC5gg3NuLHGBrdMx9YX` | `opportunity.number_of_guests` | **Two-way** (by key): read on event-page auto-sync into the Event summary's guest count; written back when the count is edited in the app. Also **read** (by id) with every open opportunity for the Opportunities pipeline's group-size filter and card line. |
| Activity Pass Count | `vFV0AVNqJTnzrO3miuHq` | `opportunity.activity_pass_count` | **Two-way** (by key): read on event-page auto-sync into the Event summary; written back when edited in the app. |
| Number of Parking Passes | `HfiRFH4P3jgBo0OCMw0F` | `opportunity.number_of_parking_passes` | **Two-way** (by key): read on event-page auto-sync into the Event summary; written back when edited in the app. |
| Number of Storage Bins | `qpNF4ub5ggXDcyhTnjkJ` | `opportunity.number_of_storage_bins` | **Two-way** (by key): read on event-page auto-sync into the Event summary; written back when edited in the app. |
| Facilitator Name | `hVsBHtTyqP0ZiWlBPoRe` | `opportunity.facilitator_name` | App **writes** (by key) when a facilitator is saved on the admin event page or submitted through the client portal. App-authoritative: never read back — edit facilitator info in the app, not GHL. |
| Facilitator Email | `9Pxt6rSb9vQCAc16iDvf` | `opportunity.facilitator_email` | Same as Facilitator Name. |
| Facilitator Phone | `fj7SjyBJZzRCjIPq9IsE` | `opportunity.facilitator_phone` | Same as Facilitator Name. |
| Proposal Link | `98j901wnmkPtIVFTaSYs` | `opportunity.proposal_link` | **Two-way.** App **writes** it (by key) with the Customer View link of the event's first proposal (the first contract created in the portal that has been sent and isn't voided or declined), whenever a contract sync changes it; blanked when there's none. **Read** (by key) on event-page auto-sync into `ghl_snapshot.links.proposal`, shown on the admin event page and in the client portal's Documents section, and filled into snippets as `{{opportunity.proposal_link}}`. For GHL workflow emails. |
| Revised Proposal Link | `GZzM6lXad23aeEhZfsjX` | `opportunity.revised_proposal_link` | **Two-way**, same rules as Proposal Link, for the newest proposal after the first (an order change restating the balance). Created 2026-09-29 (text; its display name in GHL is `revised_proposal_link`). The app finds it by key, so renaming it is fine but changing the key breaks the write. |

The admin event detail page auto-syncs from GHL on load (`src/lib/ghl/event-sync.ts`),
resolving Date of Interest, Group/Event Name, and Inquiry Type **by field key** —
renaming a field's key in GHL breaks the sync. Deleting an event from the admin
page blanks its Event Planning App ID on the opportunity.

## Contact fields

| Field | Field ID | Key | How the portal uses it |
| --- | --- | --- | --- |
| Event Link | `L8qBIvkfgyAOBeiLGKJ7` | `contact.event_link` | App **writes** the event's staff page (`PORTAL_BASE_URL` + `/admin/events/<id>/steps`) when the inquiry webhook creates the event, so GHL's notifications to coordinators can link to it: Customer Replied is a contact trigger, where opportunity fields may not fill in. Use `{{contact.event_link}}`. A contact with several events holds the newest. Blanked on delete only while it still points at the deleted event. Found **by key** (single-line text; the display name can be anything). Created 2026-12-08 through the API (single-line text). If it is ever deleted, writes are skipped quietly. Backfill existing contacts with `scripts/backfill-event-links.ts`. |

Opportunity-triggered workflows can also build the link without this field:
`https://groupsales.whitewater.org/admin/events/{{opportunity.event_planning_app_id}}/steps`.

## Native GHL properties in use (no custom field needed)

| Property | How the portal uses it |
| --- | --- |
| Opportunity `assignedTo` | App **writes** it when an Event Coordinator is picked on a reservation — the coordinator dropdown lists the location's GHL users, and the selected user is assigned to the opportunity. |
| Opportunity `pipelineStageId` | App **writes** it twice in the lifecycle: to Planning (`GHL_PLANNING_STAGE_ID`) when a room is reserved, and to Booked (`GHL_BOOKED_STAGE_ID` = `7b569908-d031-4442-aba1-7805efebedd8` in Event Sales) when the client signs a PandaDoc contract in the portal. |
| Opportunity `monetaryValue` | **Two-way**: read on event-page auto-sync into the admin-only "Value" field on the Event summary; written back when an admin edits it in the app. Once the event has PandaDoc contracts, the app sets it to the **sum of the contracts** (PandaDoc total, else app subtotal; declined/voided/failed excluded) after every contract create, edit, or status change (`opportunity_value_write_back` log) — a manual edit is overwritten by the next contract change. |
| Location users | **Read** to populate the Event Coordinator dropdown (replaces the app's manual coordinator list). |
| Contacts (`POST /contacts/upsert`) | App **upserts** a contact (no tags in the upsert, then `facilitator` added on its own so the contact keeps its other tags) whenever an event facilitator with an email or phone is saved, so staff can message facilitators from GHL Conversations and target them in workflows by tag. |
| Contacts (`GET /contacts/:id`) | App **reads** the opportunity's contact on event-page sync into `ghl_snapshot.contact` (shown as the Primary contact on the event page), and to resolve "same as current contact" facilitator saves. |
| Conversations (`GET /conversations/search`, `GET /conversations/:id/messages`) | App **reads** the primary contact's conversation history live for the event page's conversations drawer; message content is never stored. The Opportunities board also reads the location's conversation list (newest first, only what changed since the last view) and stores, per contact, just who wrote last and when (`ghl_conversation_activity`) for the card badges; when an automated message follows a person's, one history page settles whose it was. |
| Opportunity `lastStageChangeAt` | App **reads** it from the pipeline search for the cards' "in stage" badge. |
| Contact tags `Group Sales - Step N Waiting for Response` | App **reads** them from the pipeline search's embedded contact for the cards' chase badge (Step 1 Inquiry, Step 3 Coordinator, Step 4 Proposal). GHL's chase workflows add and remove them; the setup is in developer-notes §5 *Chase tags*. |
| Conversations (`POST /conversations/messages`) | App **sends** email/SMS replies from the conversations drawer through GHL, threading into the contact's existing conversation. Requires the Private Integration's *write conversation messages* scope. Emails end with GHL's `{{user.email_signature}}` merge tag, which GHL fills with the signature of the contact's assigned user (signatures live only in GHL; the API can't read them). |
| Contact `assignedTo` | App **writes** it alongside the opportunity's `assignedTo` whenever a coordinator is assigned in the portal, and **reads** it for the conversations drawer: GHL signs drawer emails as this user, so the drawer names them beside Send. |
| Contact notes (`GET`/`POST /contacts/:id/notes`) | App **reads** the primary contact's notes live for the event page's notes drawer (count badges the notepad button) and **writes** new notes, attributed via `userId` to the GHL user whose email matches the signed-in coordinator. |
| Contact tasks (`GET`/`POST /contacts/:id/tasks`, `PUT .../tasks/:taskId/completed`) | App **reads** the primary contact's tasks live for the event page's tasks drawer (open-task count badges the button), **creates** tasks (GHL requires a due date; assignee defaults to the coordinator's matching GHL user), and **toggles** completion. |

## Candidate fields (not created yet)

Create these in GHL when the corresponding push-back feature is built:

| Field (suggested) | Type | Would be used for |
| --- | --- | --- |
| Reserved Rooms | TEXT | App writes the room name(s) after a coordinator books calendar blocks, so sales sees the venue from GHL. |
| Event End Date | DATE | App would write the last day of a multi-day event (today kept only in `ghl_snapshot.eventEndDate`), so sales sees the span in GHL. |

## Looking up field ids

```sh
TOKEN=$(grep '^GHL_ACCESS_TOKEN=' .env.local | cut -d= -f2-)
curl -s "https://services.leadconnectorhq.com/locations/RVMKYLK9bHGpCQQPX4TM/customFields?model=opportunity" \
  -H "Authorization: Bearer $TOKEN" -H "Version: 2021-07-28"
```
