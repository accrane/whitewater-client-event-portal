import "server-only";

import { sanitizeRichHtml } from "@/lib/html/sanitize";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";
import type {
  EventNote,
  ScheduleBlock,
  ScheduleGroup,
  ScheduleItem,
  ScheduleTemplateItem,
} from "@/lib/schedule";
import type { Database } from "@/types/database";

type ItemInsert =
  Database["public"]["Tables"]["event_schedule_items"]["Insert"];
type TemplateItemInsert =
  Database["public"]["Tables"]["schedule_template_items"]["Insert"];

export type EventScheduleData = {
  groups: ScheduleGroup[];
  blocks: ScheduleBlock[];
  notes: EventNote[];
};

export async function getEventScheduleData(
  eventId: string,
): Promise<EventScheduleData> {
  const supabase = createServiceRoleSupabaseClient();

  const [groupsResult, blocksResult, notesResult] = await Promise.all([
    supabase
      .from("event_schedule_groups")
      .select("*")
      .eq("event_id", eventId)
      .order("sort_order"),
    supabase
      .from("event_schedule_blocks")
      .select("*")
      .eq("event_id", eventId)
      .order("start_minutes"),
    supabase
      .from("event_notes")
      .select("*")
      .eq("event_id", eventId)
      .order("sort_order"),
  ]);

  if (groupsResult.error) throw groupsResult.error;
  if (blocksResult.error) throw blocksResult.error;
  if (notesResult.error) throw notesResult.error;

  return {
    groups: (groupsResult.data ?? []) as ScheduleGroup[],
    blocks: (blocksResult.data ?? []) as ScheduleBlock[],
    notes: (notesResult.data ?? []) as EventNote[],
  };
}

export async function getScheduleItems(
  eventId: string,
): Promise<ScheduleItem[]> {
  const supabase = createServiceRoleSupabaseClient();
  const { data, error } = await supabase
    .from("event_schedule_items")
    .select("*")
    .eq("event_id", eventId)
    .order("sort_order");
  if (error) throw error;
  // Notes render as HTML on the client portal; clean them on the way out too
  // (rows saved before sanitizing existed).
  return ((data ?? []) as ScheduleItem[]).map((item) => ({
    ...item,
    note_html: sanitizeRichHtml(item.note_html),
  }));
}

export type ScheduleItemInput = {
  id?: string;
  title: string;
  description: string;
  noteHtml: string;
  sortOrder?: number;
};

export async function saveScheduleItem(
  eventId: string,
  input: ScheduleItemInput,
): Promise<void> {
  const supabase = createServiceRoleSupabaseClient();
  const values = {
    title: input.title,
    description: input.description,
    note_html: sanitizeRichHtml(input.noteHtml),
  };

  if (input.id) {
    const { error } = await supabase
      .from("event_schedule_items")
      .update(values)
      .eq("id", input.id)
      .eq("event_id", eventId);
    if (error) throw error;
    return;
  }

  const insert: ItemInsert = {
    event_id: eventId,
    ...values,
    sort_order: input.sortOrder ?? 0,
  };
  const { error } = await supabase
    .from("event_schedule_items")
    .insert(insert);
  if (error) throw error;
}

export async function deleteScheduleItem(
  eventId: string,
  itemId: string,
): Promise<void> {
  const supabase = createServiceRoleSupabaseClient();
  const { error } = await supabase
    .from("event_schedule_items")
    .delete()
    .eq("id", itemId)
    .eq("event_id", eventId);
  if (error) throw error;
}

// Swaps sort_order with the neighboring tile so ordering survives gaps or
// duplicate sort values (items are renumbered 0..n before the swap).
export async function moveScheduleItem(
  eventId: string,
  itemId: string,
  direction: "up" | "down",
): Promise<void> {
  const supabase = createServiceRoleSupabaseClient();
  const items = await getScheduleItems(eventId);
  const index = items.findIndex((item) => item.id === itemId);
  if (index === -1) return;

  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= items.length) return;

  const reordered = [...items];
  [reordered[index], reordered[targetIndex]] = [
    reordered[targetIndex],
    reordered[index],
  ];

  for (const [sortOrder, item] of reordered.entries()) {
    if (item.sort_order === sortOrder) continue;
    const { error } = await supabase
      .from("event_schedule_items")
      .update({ sort_order: sortOrder })
      .eq("id", item.id)
      .eq("event_id", eventId);
    if (error) throw error;
  }
}

// Replaces the event's timeline tiles with copies of the skeleton template.
// Copies, not references: later template edits never touch existing events,
// and per-event tiles added on the fly never touch the template.
export async function applyScheduleItemsTemplate(
  eventId: string,
): Promise<void> {
  const supabase = createServiceRoleSupabaseClient();
  const templateItems = await getScheduleTemplateItems();

  const { error: clearError } = await supabase
    .from("event_schedule_items")
    .delete()
    .eq("event_id", eventId);
  if (clearError) throw clearError;

  if (templateItems.length === 0) return;

  const inserts: ItemInsert[] = templateItems.map((item, index) => ({
    event_id: eventId,
    title: item.title,
    description: item.description,
    note_html: item.note_html,
    sort_order: index,
  }));

  const { error } = await supabase
    .from("event_schedule_items")
    .insert(inserts);
  if (error) throw error;
}

export async function getScheduleTemplateItems(): Promise<
  ScheduleTemplateItem[]
> {
  const supabase = createServiceRoleSupabaseClient();
  const { data, error } = await supabase
    .from("schedule_template_items")
    .select("*")
    .order("sort_order");
  if (error) throw error;
  return ((data ?? []) as ScheduleTemplateItem[]).map((item) => ({
    ...item,
    note_html: sanitizeRichHtml(item.note_html),
  }));
}

export async function saveScheduleTemplateItem(
  input: ScheduleItemInput,
): Promise<void> {
  const supabase = createServiceRoleSupabaseClient();
  const values = {
    title: input.title,
    description: input.description,
    note_html: sanitizeRichHtml(input.noteHtml),
  };

  if (input.id) {
    const { error } = await supabase
      .from("schedule_template_items")
      .update(values)
      .eq("id", input.id);
    if (error) throw error;
    return;
  }

  const insert: TemplateItemInsert = {
    ...values,
    sort_order: input.sortOrder ?? 0,
  };
  const { error } = await supabase
    .from("schedule_template_items")
    .insert(insert);
  if (error) throw error;
}

export async function deleteScheduleTemplateItem(itemId: string): Promise<void> {
  const supabase = createServiceRoleSupabaseClient();
  const { error } = await supabase
    .from("schedule_template_items")
    .delete()
    .eq("id", itemId);
  if (error) throw error;
}

// Same renumber-and-swap approach as moveScheduleItem.
export async function moveScheduleTemplateItem(
  itemId: string,
  direction: "up" | "down",
): Promise<void> {
  const supabase = createServiceRoleSupabaseClient();
  const items = await getScheduleTemplateItems();
  const index = items.findIndex((item) => item.id === itemId);
  if (index === -1) return;

  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= items.length) return;

  const reordered = [...items];
  [reordered[index], reordered[targetIndex]] = [
    reordered[targetIndex],
    reordered[index],
  ];

  for (const [sortOrder, item] of reordered.entries()) {
    if (item.sort_order === sortOrder) continue;
    const { error } = await supabase
      .from("schedule_template_items")
      .update({ sort_order: sortOrder })
      .eq("id", item.id);
    if (error) throw error;
  }
}
