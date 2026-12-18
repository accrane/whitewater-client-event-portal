import type { Database as GeneratedDatabase, Json } from "./database.generated";

// The app's database types: the generated schema (database.generated.ts)
// with text columns that have a check constraint narrowed to their allowed
// values. Import from here, never from the generated file.
//
// Regenerate after every migration (read-only; needs SUPABASE_DB_PASSWORD
// from .env.local):
//   npx supabase gen types typescript --schema public \
//     --db-url "postgresql://postgres:<password>@db.<project-ref>.supabase.co:5432/postgres" \
//     > generated.ts
// then reformat it into database.generated.ts (keep the header), and add
// any new check-constrained column to CheckedColumns below.

export type { Json };

type Generated = GeneratedDatabase["public"];

type EventContractStatus =
  | "draft"
  | "creating"
  | "approval"
  | "rejected"
  | "sent"
  | "viewed"
  | "completed"
  | "declined"
  | "voided"
  | "error";
type ScheduleBlockColor = "green" | "purple" | "yellow" | "blue" | "plain";
type SfPushStatus = "staged" | "approved" | "excluded" | "pushed" | "error";
type SfPullObject = "contact" | "account" | "opportunity" | "pandadoc_document";

// Table/view → column → allowed values (from the migrations' check
// constraints).
type CheckedColumns = {
  calendar_dates: { kind: "blackout" | "notice" };
  company_directory: { source: "salesforce" | "ghl" };
  company_ghl_inquiries: { matched_by: "name" | "merge" | "domain" | null };
  event_contracts: { status: EventContractStatus };
  event_schedule_blocks: { color: ScheduleBlockColor };
  event_step_marks: { status: "done" | "na" };
  events: { inquiry_source: "form" | "phone" | "salesforce" };
  ghl_conversation_activity: { last_human_direction: "inbound" | "outbound" | null };
  sf_contact_duplicates: { push_status: SfPushStatus };
  sf_contacts: { push_status: SfPushStatus };
  sf_pull_runs: { sf_object: SfPullObject; mode: "full" | "incremental" };
};

// Postgres reports every view column as nullable. These view columns never
// are (keys, counts, and coalesced flags in the view definitions).
type NonNullViewColumns = {
  company_directory:
    | "source"
    | "id"
    | "contact_count"
    | "won_count"
    | "upcoming_booked_count"
    | "has_name_dupes"
    | "ghl_inquiry_count";
  company_ghl_inquiries: "event_id" | "name_key" | "matched_by" | "booked" | "created_at";
  company_email_domains: "name_key" | "email_domain" | "people";
  sf_company_directory:
    | "sf_id"
    | "contact_count"
    | "opportunity_count"
    | "won_count"
    | "upcoming_booked_count"
    | "has_name_dupes";
};

type NonNullView<Relation, Columns> = {
  [Part in keyof Relation]: Part extends "Row"
    ? {
        [K in keyof Relation[Part]]: K extends Columns
          ? NonNullable<Relation[Part][K]>
          : Relation[Part][K];
      }
    : Relation[Part];
};

type NarrowedViews = NarrowAll<Generated["Views"]>;

// Swaps the narrowed columns in, keeping each column's optionality.
type Narrow<Shape, Columns> = {
  [K in keyof Shape]: K extends keyof Columns ? Columns[K] : Shape[K];
};

type NarrowRelation<Relation, Columns> = {
  [Part in keyof Relation]: Part extends "Row" | "Insert" | "Update"
    ? Narrow<Relation[Part], Columns>
    : Relation[Part];
};

type NarrowAll<Relations> = {
  [Name in keyof Relations]: Name extends keyof CheckedColumns
    ? NarrowRelation<Relations[Name], CheckedColumns[Name]>
    : Relations[Name];
};

export type Database = {
  public: Omit<Generated, "Tables" | "Views" | "Functions" | "Enums"> & {
    Tables: NarrowAll<Generated["Tables"]>;
    Views: {
      [Name in keyof NarrowedViews]: Name extends keyof NonNullViewColumns
        ? NonNullView<NarrowedViews[Name], NonNullViewColumns[Name]>
        : Name extends "sf_contact_duplicates"
          ? // A filtered select * of sf_contacts: the table's own types.
            Omit<NarrowedViews[Name], "Row"> & {
              Row: NarrowAll<Generated["Tables"]>["sf_contacts"]["Row"];
            }
          : NarrowedViews[Name];
    };
    Functions: Omit<Generated["Functions"], "sf_booked_business_report"> & {
      // Both bounds are nullable (null = open-ended); the generator drops that.
      sf_booked_business_report: Omit<
        Generated["Functions"]["sf_booked_business_report"],
        "Args"
      > & { Args: { range_start?: string | null; range_end?: string | null } };
    };
    Enums: Generated["Enums"] & {
      // Check-constrained text columns, kept under Enums so existing
      // Database["public"]["Enums"][...] references keep working.
      event_contract_status: EventContractStatus;
      schedule_block_color: ScheduleBlockColor;
      sf_push_status: SfPushStatus;
      sf_pull_object: SfPullObject;
    };
  };
};
