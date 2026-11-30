// "View as" lets a manager see the portal the way one coordinator does, to
// check coordinator screens without a second login. The choice lives in a
// cookie that is only honoured for managers (session.ts), so it can only
// ever narrow what someone sees. It changes what is shown and allowed, not
// who did something: anything saved while viewing as a coordinator is still
// recorded under the manager's own login. Import-free so the tests can use it.

export const VIEW_AS_COOKIE = "portal_view_as";

// The view ends by itself after a working day, so a forgotten one doesn't
// leave a manager looking at a coordinator's portal tomorrow.
export const VIEW_AS_MAX_AGE_SECONDS = 8 * 60 * 60;

// The coordinator login being viewed as, resolved the way a real sign-in
// by that login would be: their email, plus the GHL user with that email
// when there is one (events store their coordinator by GHL id, name and
// email, and "my events" matches on all three).
export type ViewAs = {
  email: string;
  ghlUserId: string | null;
  name: string | null;
};

// What to call them on screen: the GHL name when matched, else the login.
export function viewAsLabel(viewAs: ViewAs): string {
  return viewAs.name ?? viewAs.email;
}

export function serializeViewAs(viewAs: ViewAs): string {
  return JSON.stringify({
    email: viewAs.email,
    ghlUserId: viewAs.ghlUserId,
    name: viewAs.name,
  });
}

function optionalText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function parseViewAs(raw: string | null | undefined): ViewAs | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<ViewAs> | null;
    if (!value || typeof value !== "object") return null;
    const email = optionalText(value.email);
    if (!email) return null;
    return {
      email,
      ghlUserId: optionalText(value.ghlUserId),
      name: optionalText(value.name),
    };
  } catch {
    return null;
  }
}

// The coordinator this request is viewing as, or null. Only a manager's
// cookie counts: on anyone else's request it is ignored, whatever it says.
export function resolveViewAs(
  realRole: string | null,
  cookieValue: string | null | undefined,
): ViewAs | null {
  if (realRole !== "admin") return null;
  return parseViewAs(cookieValue);
}

// Coordinators choose whose work their lists show from the top bar: their
// own (the default, no cookie), every coordinator's, or one other
// coordinator's. Unlike a manager's view-as it changes only what is listed,
// never the role: a coordinator viewing someone else still can't approve
// contracts or assign coordinators. Its own cookie, only read for
// coordinator logins, so it can't mix with a manager's view-as.
export const COORDINATOR_VIEW_COOKIE = "portal_coordinator_view";

export type CoordinatorView =
  { kind: "all" } | { kind: "coordinator"; coordinator: ViewAs };

export function serializeCoordinatorView(view: CoordinatorView): string {
  if (view.kind === "all") return JSON.stringify({ kind: "all" });
  const { email, ghlUserId, name } = view.coordinator;
  return JSON.stringify({
    kind: "coordinator",
    coordinator: { email, ghlUserId, name },
  });
}

// The coordinator's choice, or null for their own work. Ignored for anyone
// who isn't a coordinator, and for a cookie that names the coordinator's
// own login (that is the default view).
export function resolveCoordinatorView(
  realRole: string | null,
  ownEmail: string | null | undefined,
  cookieValue: string | null | undefined,
): CoordinatorView | null {
  if (realRole !== "coordinator" || !cookieValue) return null;
  try {
    const value = JSON.parse(cookieValue) as {
      kind?: unknown;
      coordinator?: unknown;
    } | null;
    if (!value || typeof value !== "object") return null;
    if (value.kind === "all") return { kind: "all" };
    if (value.kind !== "coordinator") return null;
    const coordinator = parseViewAs(JSON.stringify(value.coordinator ?? null));
    if (!coordinator) return null;
    if (
      ownEmail &&
      coordinator.email.trim().toLowerCase() === ownEmail.trim().toLowerCase()
    ) {
      return null;
    }
    return { kind: "coordinator", coordinator };
  } catch {
    return null;
  }
}
