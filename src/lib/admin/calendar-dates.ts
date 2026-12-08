import "server-only";

import type {
  CalendarDate,
  CalendarDateInput,
} from "@/lib/admin/calendar-date-rules";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";

// Festivals and blackout dates on the Events Calendar (calendar_dates;
// rules in calendar-date-rules.ts). No opportunity, event or GHL record
// behind them: they only mark days.

export type CalendarDateList = {
  dates: CalendarDate[];
  // False when the table can't be read (its migration not applied yet): the
  // calendars then show no dates and the add button explains why.
  available: boolean;
};

type Row = {
  id: string;
  title: string;
  kind: "blackout" | "notice";
  start_date: string;
  end_date: string;
  notes: string | null;
  created_by: string | null;
};

function fromRow(row: Row): CalendarDate {
  return {
    id: row.id,
    title: row.title,
    kind: row.kind,
    startDate: row.start_date,
    endDate: row.end_date,
    notes: row.notes,
    createdBy: row.created_by,
  };
}

// Every calendar date touching from–to (YYYY-MM-DD, inclusive). Never
// throws.
export async function listCalendarDates(range: {
  from: string;
  to: string;
}): Promise<CalendarDateList> {
  const supabase = createServiceRoleSupabaseClient();
  const { data, error } = await supabase
    .from("calendar_dates")
    .select("id, title, kind, start_date, end_date, notes, created_by")
    .lte("start_date", range.to)
    .gte("end_date", range.from)
    .order("start_date");
  if (error) {
    console.error("Failed reading calendar dates", error.message);
    return { dates: [], available: false };
  }
  return { dates: (data ?? []).map(fromRow), available: true };
}

export async function saveCalendarDate(
  id: string | null,
  input: CalendarDateInput,
  userEmail: string | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = createServiceRoleSupabaseClient();
  const values = {
    title: input.title,
    kind: input.kind,
    start_date: input.startDate,
    end_date: input.endDate,
    notes: input.notes,
  };
  const { error } = id
    ? await supabase
        .from("calendar_dates")
        .update({ ...values, updated_at: new Date().toISOString() })
        .eq("id", id)
    : await supabase
        .from("calendar_dates")
        .insert({ ...values, created_by: userEmail });
  if (error) {
    console.error("Failed saving calendar date", error.message);
    return { ok: false, error: "Couldn't save the date. Try again." };
  }
  return { ok: true };
}

export async function deleteCalendarDate(
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = createServiceRoleSupabaseClient();
  const { error } = await supabase.from("calendar_dates").delete().eq("id", id);
  if (error) {
    console.error("Failed deleting calendar date", error.message);
    return { ok: false, error: "Couldn't delete the date. Try again." };
  }
  return { ok: true };
}
