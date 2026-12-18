// Body shapes for PUT /opportunities/{id} (GHL API v2, Version 2021-07-28).
// Kept free of runtime imports so tests can exercise them directly.
export type OpportunityUpdateBody = {
  pipelineId?: string;
  pipelineStageId?: string;
  assignedTo?: string;
  monetaryValue?: number;
  customFields?: { id: string; field_value: string }[];
};

export function buildEventFieldWriteBackBody(
  fieldId: string,
  portalEventId: string,
): OpportunityUpdateBody {
  return {
    customFields: [{ id: fieldId, field_value: portalEventId }],
  };
}

export function buildPortalLinkWriteBackBody(
  fieldId: string,
  portalLink: string,
): OpportunityUpdateBody {
  return {
    customFields: [{ id: fieldId, field_value: portalLink }],
  };
}

export function buildPlanningStageBody(
  pipelineId: string,
  planningStageId: string,
): OpportunityUpdateBody {
  return { pipelineId, pipelineStageId: planningStageId };
}

// App fields → opportunity custom fields, for fields that exist in this GHL
// location (`fieldIndex`: field key → id). A field GHL doesn't have is left
// out; null blanks the field.
export function buildCustomFieldUpdates<Field extends string>(
  keys: Readonly<Record<Field, string>>,
  fieldIndex: ReadonlyMap<string, string>,
  values: Readonly<Record<NoInfer<Field>, string | number | null>>,
): { id: string; field_value: string }[] {
  return (Object.entries(keys) as [Field, string][]).flatMap(([field, key]) => {
    const fieldId = fieldIndex.get(key);
    if (!fieldId) return [];
    const value = values[field];
    return [{ id: fieldId, field_value: value === null ? "" : String(value) }];
  });
}
