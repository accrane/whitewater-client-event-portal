import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { getUserRole } from "@/lib/admin/roles";
import {
  getPortalOrigin,
  isAllowedRequestOrigin,
  isServerToServerApiPath,
} from "@/lib/http/request-origin";
import type { Database } from "@/types/database";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // /api: staff and client-portal routes answer only to pages on the
  // portal's own origin, so another site (even another *.whitewater.org one)
  // can't make a signed-in browser send a text or book a room. Each route
  // still checks the caller itself; webhooks from GHL/PandaDoc servers are
  // left alone. No Supabase call here: /api routes read the session themselves.
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    if (
      !isServerToServerApiPath(pathname) &&
      !isAllowedRequestOrigin(request.headers.get("origin"), [
        getPortalOrigin(),
        request.nextUrl.origin,
      ])
    ) {
      return NextResponse.json(
        { error: "Cross-origin request blocked" },
        { status: 403 },
      );
    }
    return NextResponse.next();
  }

  let response = NextResponse.next({
    request,
  });

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );

          response = NextResponse.next({ request });

          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const isLoginPage = pathname === "/admin/login";
  const isAdminRoute = pathname === "/admin" || pathname.startsWith("/admin/");

  // getClaims() refreshes an expiring session (writing the new cookies via
  // setAll above) and verifies the access token's signature locally against
  // the project's published signing keys, so most navigations make no Auth
  // round trip here. (On a project still using the legacy shared secret it
  // asks Supabase Auth instead, as getUser() did.) The claims can lag a
  // role change until the token refreshes (about an hour), which is fine
  // for routing: every page, action and API route checks the live user
  // itself (lib/admin/session.ts), and that check is the authoritative one.
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims ?? null;
  const signedIn = Boolean(claims?.sub);
  // Staff = signed in with a portal role.
  let isStaff = claims
    ? getUserRole({
        app_metadata: claims.app_metadata ?? null,
        is_anonymous: claims.is_anonymous,
      }) !== null
    : false;

  // Sending a signed-in user from the login page to /admin is the one
  // decision the page check can't correct: if their role was just removed,
  // /admin sends them back here and stale claims would bounce them again.
  // So that case confirms with Supabase Auth.
  if (isLoginPage && isStaff) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    isStaff = user ? getUserRole(user) !== null : false;
  }

  if (isAdminRoute && !isLoginPage && !signedIn) {
    const url = request.nextUrl.clone();
    url.pathname = "/admin/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  // Signed in, but the account has no portal role (a public sign-up, or a
  // user added outside System → Users): explain on the login page.
  if (isAdminRoute && !isLoginPage && !isStaff) {
    const url = request.nextUrl.clone();
    url.pathname = "/admin/login";
    url.search = "?error=no-access";
    return NextResponse.redirect(url);
  }

  if (isLoginPage && isStaff) {
    const url = request.nextUrl.clone();
    url.pathname = "/admin";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ["/admin/:path*", "/api/:path*"],
};
