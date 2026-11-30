import {
  calendarErrorResponse,
  requireCoordinatorAssignerApiUser,
} from "@/lib/admin/calendar-api";
import { listGhlCoordinatorUsers } from "@/lib/ghl/location-data";
import { assignCoordinatorToOpportunity } from "@/lib/ghl/opportunity-sync";

// Assign or change an opportunity's coordinator from the pipeline board's
// coordinator tab. POST {ghlUserId, contactId?}. Managers only. Only GHL
// coordinators (ACCOUNT-USER) can be picked, the same people every other
// coordinator picker offers.

export async function POST(
  request: Request,
  { params }: { params: Promise<{ opportunityId: string }> },
) {
  try {
    const user = await requireCoordinatorAssignerApiUser();
    const { opportunityId } = await params;
    const payload = (await request.json()) as {
      ghlUserId?: string;
      contactId?: string;
    };
    const ghlUserId = payload.ghlUserId?.trim();
    if (!ghlUserId) {
      return Response.json({ error: "Pick a coordinator." }, { status: 400 });
    }

    const coordinators = await listGhlCoordinatorUsers();
    const coordinator = coordinators.find((candidate) => candidate.id === ghlUserId);
    if (!coordinator) {
      return Response.json(
        { error: "That coordinator wasn't found in GoHighLevel." },
        { status: 400 },
      );
    }

    const outcome = await assignCoordinatorToOpportunity(opportunityId, ghlUserId, {
      contactId: payload.contactId?.trim() || null,
      assignedByEmail: user.email ?? null,
    });
    if (!outcome.ok) {
      return Response.json({ error: outcome.error }, { status: 502 });
    }
    return Response.json({ coordinator: { id: coordinator.id, name: coordinator.name } });
  } catch (error) {
    return calendarErrorResponse(error);
  }
}
