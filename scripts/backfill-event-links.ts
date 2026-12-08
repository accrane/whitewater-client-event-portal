// One-time catch-up: writes the Event Link contact field (key
// contact.event_link, see src/lib/ghl/event-link.ts) for contacts whose
// portal events were created before the portal started writing it
// (2026-12-08). New inquiries get it automatically. Runnable outside Next:
//   PORTAL_BASE_URL=https://groupsales.whitewater.org npx tsx --env-file=.env.local scripts/backfill-event-links.ts [--apply] [--limit=N] [--include-closed]
// Dry run by default: prints what would be written. --apply writes to GHL.
// Needs the Event Link contact field to exist in GHL first.
// Open and won opportunities are considered; --include-closed adds lost and
// abandoned ones. A contact with several events gets the one on its newest
// open opportunity.

import { buildEventStepsUrl } from "../src/lib/admin/portal-urls";
import { appConfig } from "../src/lib/env";
import { planContactEventLinks } from "../src/lib/ghl/contact-assignment";
import { writeEventLinkToContact } from "../src/lib/ghl/event-link";
import {
  searchPipelineOpportunities,
  type GhlOpportunityStatus,
} from "../src/lib/ghl/opportunities";
import { createServiceRoleSupabaseClient } from "../src/lib/supabase/server";

const apply = process.argv.includes("--apply");
const includeClosed = process.argv.includes("--include-closed");
const limitArg = process.argv.find((arg) => arg.startsWith("--limit="));
const limit = limitArg ? Number(limitArg.slice("--limit=".length)) : Infinity;

if (!Number.isFinite(limit) && limitArg) {
  console.error(`Bad --limit value "${limitArg}"`);
  process.exit(1);
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  // The links have to open the live site; .env.local points at localhost.
  if (apply && !/^https:\/\//.test(appConfig.portalBaseUrl)) {
    console.error(
      `PORTAL_BASE_URL is ${appConfig.portalBaseUrl}; links would point there. ` +
        "Run with PORTAL_BASE_URL=https://groupsales.whitewater.org in front of the command.",
    );
    process.exit(1);
  }

  const statuses: GhlOpportunityStatus[] = includeClosed
    ? ["open", "won", "lost", "abandoned"]
    : ["open", "won"];
  const opportunities = (
    await Promise.all(statuses.map((status) => searchPipelineOpportunities(status)))
  ).flat();
  console.log(`${opportunities.length} opportunities read (${statuses.join(", ")}).`);

  // Portal events by opportunity id, in batches.
  const supabase = createServiceRoleSupabaseClient();
  const eventByOpportunity = new Map<string, { id: string; ghl_location_id: string | null }>();
  const ids = opportunities.map((opportunity) => opportunity.id);
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase
      .from("events")
      .select("id, ghl_opportunity_id, ghl_location_id")
      .in("ghl_opportunity_id", ids.slice(i, i + 100));
    if (error) throw new Error(`Couldn't read portal events: ${error.message}`);
    for (const row of (data ?? []) as {
      id: string;
      ghl_opportunity_id: string;
      ghl_location_id: string | null;
    }[]) {
      eventByOpportunity.set(row.ghl_opportunity_id, row);
    }
  }

  const plan = planContactEventLinks(
    opportunities.map((opportunity) => ({
      id: opportunity.id,
      contactId: opportunity.contact?.id ?? null,
      assignedTo: opportunity.assignedTo,
      status: opportunity.status,
      createdAt: opportunity.createdAt,
      eventId: eventByOpportunity.get(opportunity.id)?.id ?? null,
    })),
  ).slice(0, limit);
  console.log(
    `${plan.length} contacts have a portal event${
      apply ? " — applying." : " — dry run (pass --apply to write)."
    }`,
  );

  const counts = { written: 0, failed: 0, would: 0 };
  for (const item of plan) {
    const link = buildEventStepsUrl(appConfig.portalBaseUrl, item.eventId);
    if (!apply) {
      counts.would += 1;
      console.log(`would set  ${item.contactId} → ${link}`);
      continue;
    }
    const result = await writeEventLinkToContact({
      id: item.eventId,
      ghl_contact_id: item.contactId,
      ghl_location_id:
        eventByOpportunity.get(item.opportunityId)?.ghl_location_id ?? null,
    });
    if (result.ok) {
      counts.written += 1;
      console.log(`written    ${item.contactId} → ${link}`);
    } else {
      counts.failed += 1;
      console.error(`FAILED     ${item.contactId}: ${result.error}`);
      // A missing field fails every contact the same way; stop at the first.
      if (result.skipped) break;
    }
    // Stay well under GHL's burst limit (100 requests / 10 s).
    await pause(150);
  }

  console.log(
    apply
      ? `Done: ${counts.written} written, ${counts.failed} failed.`
      : `Dry run: ${counts.would} would be written. Links use ${appConfig.portalBaseUrl}.`,
  );
  if (counts.failed > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
