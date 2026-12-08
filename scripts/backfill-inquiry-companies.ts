// One-time catch-up: stores the inquiry's company (ghl_snapshot.companyName)
// on portal events made before the inquiry webhook started saving it
// (2026-12-08), so they show on the Companies page. Reads GHL, writes only
// the portal event, the same as opening the event page. Safe to re-run:
// events that already have a company are skipped. Runnable outside Next:
//   npx tsx --env-file=.env.local scripts/backfill-inquiry-companies.ts

import { storeInquiryCompany } from "../src/lib/ghl/event-sync";
import { createServiceRoleSupabaseClient } from "../src/lib/supabase/server";
import type { Database } from "../src/types/database";

type EventRow = Database["public"]["Tables"]["events"]["Row"];

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const supabase = createServiceRoleSupabaseClient();
  const { data, error } = await supabase
    .from("events")
    .select("*")
    .not("ghl_opportunity_id", "is", null)
    .is("ghl_snapshot->>companyName", null);
  if (error) throw new Error(`Couldn't read events: ${error.message}`);
  const events = (data ?? []) as EventRow[];
  console.log(`${events.length} inquiry events have no company stored.`);

  for (const event of events) {
    await storeInquiryCompany(event);
    // Stay well under GHL's burst limit (100 requests / 10 s).
    await pause(200);
  }

  const { count } = await supabase
    .from("events")
    .select("id", { count: "exact", head: true })
    .not("ghl_opportunity_id", "is", null)
    .not("ghl_snapshot->>companyName", "is", null);
  console.log(`Done. ${count ?? 0} inquiry events now have a company.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
