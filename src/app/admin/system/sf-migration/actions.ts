"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { setSfContactStatus } from "@/lib/admin/sf-migration";
import { requireAdminUser } from "@/lib/admin/users";
import { pullSalesforceAccounts } from "@/lib/salesforce/accounts";
import { pullSalesforceContacts } from "@/lib/salesforce/contacts";
import { importSalesforceBookedEvents } from "@/lib/salesforce/event-import-run";
import { pullSalesforceOpportunities } from "@/lib/salesforce/opportunities";
import { pullSalesforcePandaDocDocuments } from "@/lib/salesforce/pandadoc-documents";

const SF_MIGRATION_PATH = "/admin/system/sf-migration";

// Row actions carry the current filter query string so redirects land back
// on the same filtered view. Other screens that reuse these actions (the
// company detail page's contact list) pass an admin-relative `returnTo`
// path instead.
function returnPath(formData: FormData): string {
  const returnTo = String(formData.get("returnTo") || "");
  if (returnTo.startsWith("/admin/")) return returnTo;
  const params = String(formData.get("returnParams") || "");
  return params ? `${SF_MIGRATION_PATH}?${params}` : SF_MIGRATION_PATH;
}

function withMessage(path: string, key: "notice" | "error", message: string): string {
  const joiner = path.includes("?") ? "&" : "?";
  return `${path}${joiner}${key}=${encodeURIComponent(message)}`;
}

function done(formData: FormData, message: string): never {
  revalidatePath(SF_MIGRATION_PATH);
  const target = returnPath(formData);
  if (!target.startsWith(SF_MIGRATION_PATH)) {
    revalidatePath(target.split("?")[0]);
  }
  redirect(withMessage(target, "notice", message));
}

function fail(formData: FormData, message: string): never {
  redirect(withMessage(returnPath(formData), "error", message));
}

export async function pullContactsAction(formData: FormData) {
  await requireAdminUser();

  const mode = formData.get("mode") === "full" ? "full" : "incremental";

  let summary: string;
  try {
    const result = await pullSalesforceContacts(mode);
    summary = `Pull complete (${result.mode}): ${result.seen} contacts checked, ${result.upserted} added or updated.`;
  } catch (error) {
    fail(
      formData,
      error instanceof Error ? `Pull failed: ${error.message}` : "Pull failed.",
    );
  }

  done(formData, summary);
}

export async function excludeContactAction(formData: FormData) {
  await requireAdminUser();

  const sfId = String(formData.get("sfId") || "");
  const name = String(formData.get("name") || "Contact");

  try {
    await setSfContactStatus(sfId, "excluded");
  } catch (error) {
    fail(formData, error instanceof Error ? error.message : "Update failed.");
  }

  done(formData, `${name} excluded from the migration.`);
}

export async function restoreContactAction(formData: FormData) {
  await requireAdminUser();

  const sfId = String(formData.get("sfId") || "");
  const name = String(formData.get("name") || "Contact");

  try {
    await setSfContactStatus(sfId, "staged");
  } catch (error) {
    fail(formData, error instanceof Error ? error.message : "Update failed.");
  }

  done(formData, `${name} restored to staged.`);
}

export async function approveContactAction(formData: FormData) {
  await requireAdminUser();

  const sfId = String(formData.get("sfId") || "");
  const name = String(formData.get("name") || "Contact");

  try {
    await setSfContactStatus(sfId, "approved");
  } catch (error) {
    fail(formData, error instanceof Error ? error.message : "Update failed.");
  }

  done(formData, `${name} approved for push.`);
}

// Booked Salesforce events → portal events (plan E1). Pulls what changed in
// Salesforce first so the import sees today's bookings; a failed pull is
// reported but the import still runs on what is staged.
export async function importSalesforceEventsAction(formData: FormData) {
  const { user } = await requireAdminUser();

  const pullFailures: string[] = [];
  for (const [label, pull] of [
    ["accounts", pullSalesforceAccounts],
    ["contacts", pullSalesforceContacts],
    ["opportunities", pullSalesforceOpportunities],
    ["documents", pullSalesforcePandaDocDocuments],
  ] as const) {
    try {
      await pull("incremental");
    } catch (error) {
      pullFailures.push(
        `${label} (${error instanceof Error ? error.message : "failed"})`,
      );
    }
  }

  let summary: string;
  try {
    const result = await importSalesforceBookedEvents({ byEmail: user.email ?? null });
    summary = [
      `Imported ${result.created} new ${result.created === 1 ? "event" : "events"}; refreshed ${result.refreshed}.`,
      result.unassigned
        ? `${result.unassigned} new ${result.unassigned === 1 ? "event has" : "events have"} no coordinator: their Salesforce owner isn't a GoHighLevel user.`
        : null,
      result.roomsBooked
        ? `Booked ${result.roomsBooked} ${result.roomsBooked === 1 ? "room" : "rooms"} on the Room Calendar.`
        : null,
      result.roomConflicts
        ? `${result.roomConflicts} ${result.roomConflicts === 1 ? "room was" : "rooms were"} already taken at that time, so ${result.roomConflicts === 1 ? "it wasn't" : "they weren't"} booked: check those events.`
        : null,
      result.unknownFacilities.length
        ? `No portal room for: ${result.unknownFacilities.join(", ")}.`
        : null,
      result.noLongerBooked
        ? `${result.noLongerBooked} imported ${result.noLongerBooked === 1 ? "event is" : "events are"} no longer booked in Salesforce.`
        : null,
      pullFailures.length
        ? `The Salesforce pull failed for ${pullFailures.join(", ")}, so those used the last staged copy.`
        : null,
    ]
      .filter(Boolean)
      .join(" ");
  } catch (error) {
    fail(formData, error instanceof Error ? error.message : "The import failed.");
  }

  revalidatePath("/admin/events");
  done(formData, summary);
}
